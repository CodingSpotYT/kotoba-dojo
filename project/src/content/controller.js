// Page-wide furigana controller: scanning, visibility gating, batching, mutation handling.
import { hasKanji } from '../shared/kana.js';
import { collectTextNodes } from './detect.js';
import { engine } from './engine-client.js';
import * as R from './render.js';
import cssText from './content.css';

const YT_CAPTION_SELECTOR = '.ytp-caption-window-container';
let sharedSheet = null;
function getSheet() {
  if (sharedSheet !== null) return sharedSheet;
  try { sharedSheet = new CSSStyleSheet(); sharedSheet.replaceSync(cssText); } catch { sharedSheet = false; }
  return sharedSheet;
}
export function adoptInto(shadowRoot) {
  const sheet = getSheet();
  if (sheet && !shadowRoot.adoptedStyleSheets.includes(sheet)) shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet];
  else if (!sheet) {
    const st = document.createElement('style'); st.textContent = cssText; st.setAttribute('data-fgn-skip', ''); shadowRoot.prepend(st);
  }
}

export class Controller {
  constructor(getSettings, { skipYouTubeCaptions = false } = {}) {
    this.getSettings = getSettings;
    this.skipYT = skipYouTubeCaptions;
    this.running = false;
    this.queue = new Set();
    this.pending = new Map(); // element -> Set<Text> waiting for visibility
    this.done = new WeakMap(); // Text -> last string we decided about
    this.pendingRoots = new Set();
    this.shadowSeen = new WeakSet();
    this.stats = { rendered: 0, queued: 0, errors: 0 };
    this.mo = null; this.io = null; this.timer = null; this.flushing = false;
  }

  get settings() { return this.getSettings(); }
  modeFor = (ctx) => {
    const s = this.settings;
    return ctx === 'yt' && s.ytMode !== 'inherit' ? s.ytMode : s.displayMode;
  };
  extraReject = (el) => this.skipYT && el.matches && el.matches(YT_CAPTION_SELECTOR);

  start() {
    if (this.running) return;
    this.running = true;
    if (this.settings.visibleOnly && 'IntersectionObserver' in window) {
      this.io = new IntersectionObserver((entries) => this.onIntersect(entries), { rootMargin: '700px 0px' });
    }
    this.mo = new MutationObserver((recs) => this.onMutations(recs));
    this.observe(document.documentElement || document);
    this.scan(document.body || document.documentElement);
  }

  stop() {
    this.running = false;
    if (this.mo) this.mo.disconnect();
    if (this.io) this.io.disconnect();
    clearTimeout(this.timer); this.timer = null;
    this.mo = this.io = null;
    this.queue.clear(); this.pending.clear(); this.pendingRoots.clear();
    R.restoreAll();
    this.done = new WeakMap();
  }

  observe(target) {
    if (this.mo && this.settings.dynamic) this.mo.observe(target, { childList: true, subtree: true, characterData: true });
  }

  onShadow = (sr) => {
    if (this.shadowSeen.has(sr)) return;
    this.shadowSeen.add(sr);
    adoptInto(sr);
    this.observe(sr);
  };

  scan(root) {
    const nodes = collectTextNodes(root, { extraReject: this.extraReject, onShadow: this.onShadow });
    for (const n of nodes) this.consider(n);
  }

  consider(node) {
    const text = node.nodeValue;
    if (!text || this.done.get(node) === text || R.isRendered(node) || !hasKanji(text)) return;
    const el = node.parentElement;
    if (this.io && el) {
      let set = this.pending.get(el);
      if (!set) { set = new Set(); this.pending.set(el, set); this.io.observe(el); }
      set.add(node);
    } else {
      this.enqueue(node);
    }
  }

  onIntersect(entries) {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const set = this.pending.get(e.target);
      this.pending.delete(e.target);
      this.io.unobserve(e.target);
      if (set) for (const n of set) this.enqueue(n);
    }
  }

  enqueue(node) {
    this.queue.add(node);
    this.stats.queued = this.queue.size;
    this.schedule(0);
  }

  schedule(delay) {
    if (this.timer || !this.running) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, delay);
  }

  async flush() {
    if (this.flushing || !this.running) return;
    this.flushing = true;
    try {
      const size = Math.max(5, this.settings.batchSize | 0);
      while (this.queue.size && this.running) {
        const batch = [];
        for (const n of this.queue) { this.queue.delete(n); batch.push(n); if (batch.length >= size) break; }
        const entries = [];
        for (const n of batch) {
          const t = n.nodeValue;
          if (n.isConnected && t && hasKanji(t) && !R.isRendered(n)) entries.push([n, t]);
        }
        if (entries.length) {
          let results;
          try { results = await engine.process(entries.map((e) => e[1]), { cache: this.settings.cacheEnabled }); }
          catch (e) { this.stats.errors++; continue; }
          if (!this.running) return;
          entries.forEach(([n, t], i) => {
            this.done.set(n, t);
            if (n.isConnected && n.nodeValue === t && results[i]) {
              if (R.applyToTextNode(n, results[i], this.modeFor('page'), 'page')) this.stats.rendered++;
            }
          });
          this.mo && this.mo.takeRecords(); // drop our own mutations
        }
        this.stats.queued = this.queue.size;
        await new Promise((r) => setTimeout(r, 0)); // yield to the page between batches
      }
    } finally {
      this.flushing = false;
      if (this.queue.size) this.schedule(0);
    }
  }

  onMutations(records) {
    for (const rec of records) {
      if (rec.type === 'characterData') {
        const n = rec.target;
        const r = R.getRecord(n);
        if (r) {
          if (n.nodeValue === '' || !n.nodeValue) continue; // our own blanking
          R.restoreTextNode(n); // the site rewrote this node: start over with the new text
          this.done.delete(n);
        }
        this.pendingRoots.add(n);
      } else {
        for (const n of rec.removedNodes) if (n.nodeType === 3) R.cleanupRemoved(n);
        for (const n of rec.addedNodes) {
          if (n.nodeType === 1 && (n.classList.contains('fgn-wrap') || n.id === 'fgn-dict-host')) continue;
          if (n.nodeType === 1 || n.nodeType === 3) this.pendingRoots.add(n);
        }
      }
    }
    if (this.pendingRoots.size && !this.mutTimer) {
      this.mutTimer = setTimeout(() => {
        this.mutTimer = null;
        const roots = [...this.pendingRoots]; this.pendingRoots.clear();
        for (const root of roots) if (root.isConnected) this.scan(root);
        R.pruneDisconnected();
      }, Math.max(0, this.settings.debounceMs | 0));
    }
  }

  /** Re-render existing wrappers after a display-mode change without re-tokenizing. */
  rerender() { R.rerenderAll(this.modeFor); }
  status() { return { running: this.running, ...this.stats, live: R.liveCount() }; }
}
