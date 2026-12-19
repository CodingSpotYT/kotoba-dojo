// English -> Japanese page translator. Replaces text in place, then the existing furigana
// controller annotates the Japanese. Original English is kept so the page can be restored.
import { isSkipped, USERNAME_SELECTOR } from './detect.js';
import { translator } from './translate-client.js';
import { looksEnglish, glossaryLookup, pageLooksJapanese, preserveSpace } from '../shared/translate-util.js';
import * as R from './render.js';

const BLOCK_SEL = [
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'td', 'th', 'dt', 'dd', 'figcaption', 'blockquote',
  'label', 'button', 'legend', 'caption', 'summary',
  'yt-formatted-string', '#content-text', '.ytp-caption-segment', '[role="heading"]',
].join(',');
const SMALL_SEL = 'a,span,div';
const YT_CAPTION_SELECTOR = '.ytp-caption-window-container';
const MARK_OPEN = (i) => `⟦${i}⟧`;
const MARK_CLOSE = (i) => `⟦/${i}⟧`;
const MARK_RE = /⟦\/?(\d+)⟧/g;

const records = new WeakMap(); // Text -> { original, translated }
const live = new Set();

function skipElement(el, extraReject) {
  if (!el) return true;
  if (isSkipped(el) || (extraReject && extraReject(el))) return true;
  try { if (el.closest(USERNAME_SELECTOR)) return true; } catch {}
  return false;
}

function collectEnglishText(root, extraReject) {
  const out = [];
  if (!root) return out;
  const consider = (n) => {
    const p = n.parentElement;
    if (!p || skipElement(p, extraReject) || R.isRendered(n)) return;
    const rec = records.get(n);
    const text = n.nodeValue;
    if (rec && (text === rec.translated || text === '')) return;
    if (looksEnglish(text)) out.push(n);
  };
  if (root.nodeType === 3) { consider(root); return out; }
  if (root.nodeType === 1 && skipElement(root, extraReject)) return out;
  const doc = root.ownerDocument || root;
  const walker = doc.createTreeWalker(root, 1 | 4, {
    acceptNode(n) {
      if (n.nodeType === 1) {
        if (skipElement(n, extraReject)) return 2;
        if (n.shadowRoot) out.push(...collectEnglishText(n.shadowRoot, extraReject));
        return 3;
      }
      return 1;
    },
  });
  while (walker.nextNode()) consider(walker.currentNode);
  if (root.nodeType === 1 && root.shadowRoot) out.push(...collectEnglishText(root.shadowRoot, extraReject));
  return out;
}

function nearestBlock(node) {
  const el = node.parentElement;
  if (!el) return null;
  const semantic = el.closest(BLOCK_SEL);
  if (semantic) return semantic;
  const box = el.closest(SMALL_SEL);
  if (box && (box.innerText || '').trim().length <= 400 && !box.querySelector(BLOCK_SEL)) return box;
  return el;
}

function serializeBlock(block, extraReject) {
  const texts = [];
  const parts = [];
  const walk = (node) => {
    if (node.nodeType === 3) {
      const rec = records.get(node);
      const value = rec ? rec.original : node.nodeValue;
      if (!value) return;
      if (R.isRendered(node)) return;
      if (!rec && !looksEnglish(value)) return;
      const i = texts.length;
      texts.push(node);
      parts.push(MARK_OPEN(i) + value + MARK_CLOSE(i));
      return;
    }
    if (node.nodeType !== 1) return;
    if (node !== block && skipElement(node, extraReject)) return;
    for (const c of node.childNodes) walk(c);
  };
  walk(block);
  return { texts, source: parts.join('') };
}

function parseMarked(translated, count) {
  const found = new Array(count).fill(null);
  const re = /⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g;
  let m, n = 0;
  while ((m = re.exec(translated))) {
    const i = Number(m[1]);
    if (i >= 0 && i < count) { found[i] = m[2]; n++; }
  }
  return n === count ? found : null;
}

function applyTranslation(node, original, translated) {
  if (!translated || translated === original) {
    records.set(node, { original, translated: original });
    live.add(node);
    return false;
  }
  const next = preserveSpace(original, translated);
  node.nodeValue = next;
  records.set(node, { original, translated: next });
  live.add(node);
  return true;
}

export function restoreTranslated(node) {
  const rec = records.get(node);
  if (!rec) return;
  if (R.isRendered(node)) R.restoreTextNode(node);
  if (node.nodeValue === rec.translated || node.nodeValue === '') node.nodeValue = rec.original;
  records.delete(node);
  live.delete(node);
}

export function restoreAllTranslated() {
  for (const n of [...live]) restoreTranslated(n);
}

export function translationRecord(node) { return records.get(node); }

export class PageTranslator {
  constructor(getSettings, { skipYouTubeCaptions = false } = {}) {
    this.getSettings = getSettings;
    this.skipYT = skipYouTubeCaptions;
    this.running = false;
    this.queue = [];
    this.seen = new WeakSet();
    this.pendingRoots = new Set();
    this.stats = { translated: 0, queued: 0, errors: 0 };
    this.mo = null; this.io = null; this.timer = null; this.flushing = false;
    this.pending = new Map();
  }

  get settings() { return this.getSettings(); }
  extraReject = (el) => this.skipYT && el.matches && el.matches(YT_CAPTION_SELECTOR);

  start() {
    if (this.running) return;
    if (pageLooksJapanese()) return;
    this.running = true;
    if (this.settings.visibleOnly && 'IntersectionObserver' in window) {
      this.io = new IntersectionObserver((entries) => this.onIntersect(entries), { rootMargin: '800px 0px' });
    }
    this.mo = new MutationObserver((recs) => this.onMutations(recs));
    if (this.settings.dynamic) this.mo.observe(document.documentElement || document, { childList: true, subtree: true, characterData: true });
    this.scan(document.body || document.documentElement);
    translator.prepare().catch(() => {});
  }

  stop() {
    this.running = false;
    if (this.mo) this.mo.disconnect();
    if (this.io) this.io.disconnect();
    clearTimeout(this.timer); this.timer = null;
    this.mo = this.io = null;
    this.queue = []; this.pending.clear(); this.pendingRoots.clear();
    restoreAllTranslated();
    this.seen = new WeakSet();
  }

  scan(root) {
    const nodes = collectEnglishText(root, this.extraReject);
    const blocks = new Set();
    for (const n of nodes) {
      const block = nearestBlock(n);
      if (block) blocks.add(block);
      else this.consider(n);
    }
    for (const b of blocks) this.considerBlock(b);
  }

  consider(node) {
    if (this.seen.has(node) && records.has(node)) return;
    const el = node.parentElement;
    if (this.io && el) {
      let set = this.pending.get(el);
      if (!set) { set = new Set(); this.pending.set(el, set); this.io.observe(el); }
      set.add(node);
    } else this.enqueue(node);
  }

  considerBlock(block) {
    const nodes = collectEnglishText(block, this.extraReject);
    for (const n of nodes) this.consider(n);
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
    if (!this.queue.includes(node)) this.queue.push(node);
    this.stats.queued = this.queue.length;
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
      const size = Math.max(8, Math.min(40, this.settings.batchSize | 0));
      while (this.queue.length && this.running) {
        const batchNodes = this.queue.splice(0, size);
        const blocks = [];
        const seenBlocks = new Set();
        for (const n of batchNodes) {
          if (!n.isConnected) continue;
          const block = nearestBlock(n) || n.parentElement;
          if (block && !seenBlocks.has(block)) { seenBlocks.add(block); blocks.push(block); }
        }
        const jobs = [];
        for (const block of blocks) {
          const pack = serializeBlock(block, this.extraReject);
          const usable = pack.texts.filter((n) => n.isConnected && looksEnglish((records.get(n) || {}).original || n.nodeValue));
          if (!usable.length) continue;
          jobs.push(pack);
        }
        const payloads = [];
        const glossaryHits = [];
        for (const job of jobs) {
          const originals = job.texts.map((n) => (records.get(n) || {}).original || n.nodeValue);
          const gloss = originals.length === 1 ? glossaryLookup(originals[0]) : null;
          if (gloss) glossaryHits.push({ job, gloss });
          else payloads.push(job);
        }
        for (const hit of glossaryHits) this.applyJob(hit.job, [hit.gloss]);
        if (payloads.length) {
          let results;
          try { results = await translator.translate(payloads.map((j) => j.source)); }
          catch { this.stats.errors++; continue; }
          if (!this.running) return;
          payloads.forEach((job, i) => {
            const parsed = results[i] && parseMarked(results[i], job.texts.length);
            if (parsed) this.applyJob(job, parsed);
            else this.fallbackNodes(job);
          });
        }
        this.mo && this.mo.takeRecords();
        this.stats.queued = this.queue.length;
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      this.flushing = false;
      if (this.queue.length) this.schedule(0);
    }
  }

  applyJob(job, parts) {
    job.texts.forEach((node, i) => {
      if (!node.isConnected) return;
      const rec = records.get(node);
      const original = rec ? rec.original : node.nodeValue;
      if (rec && node.nodeValue !== rec.translated && node.nodeValue !== rec.original && node.nodeValue !== '') return;
      if (R.isRendered(node)) R.restoreTextNode(node);
      if (applyTranslation(node, original, parts[i] || original)) this.stats.translated++;
      this.seen.add(node);
    });
  }

  async fallbackNodes(job) {
    const originals = job.texts.map((n) => (records.get(n) || {}).original || n.nodeValue);
    const glossed = originals.map((t) => glossaryLookup(t));
    const need = originals.map((t, i) => glossed[i] ? null : t.trim());
    let translated;
    try { translated = await translator.translate(need.map((t) => t || 'OK')); }
    catch { this.stats.errors++; return; }
    this.applyJob(job, originals.map((t, i) => glossed[i] || translated[i] || t));
  }

  onMutations(recordsMut) {
    for (const rec of recordsMut) {
      if (rec.type === 'characterData') {
        const n = rec.target;
        const tr = records.get(n);
        if (tr) {
          if (n.nodeValue === '' || n.nodeValue === tr.translated) continue; // furigana blanking or our write
          if (n.nodeValue === tr.original) continue;
          records.delete(n); live.delete(n); this.seen.delete(n);
        }
        this.pendingRoots.add(n);
      } else {
        for (const n of rec.removedNodes) if (n.nodeType === 3) { records.delete(n); live.delete(n); }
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
      }, Math.max(0, this.settings.debounceMs | 0));
    }
  }

  status() { return { running: this.running, ...this.stats, live: live.size }; }
}

export async function translateCaptionText(text) {
  if (!looksEnglish(text)) return text;
  const gloss = glossaryLookup(text);
  if (gloss) return preserveSpace(text, gloss);
  const [ja] = await translator.translate([text.trim()]);
  return ja ? preserveSpace(text, ja) : text;
}
