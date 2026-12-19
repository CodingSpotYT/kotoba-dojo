// YouTube caption integration.
//  Live path  : MutationObserver on the caption window; each caption text node is rendered through the
//               same ruby renderer as the page, synchronously when the string is already cached.
//  Prefetch   : pre-processes the whole timed-text track so furigana is ready before a line appears.
//               Works only if YouTube serves the track to this page (see README "Known limitations").
import { hasKanji } from '../shared/kana.js';
import { siteTranslateAllowed } from '../shared/settings.js';
import { looksEnglish } from '../shared/translate-util.js';
import { engine } from './engine-client.js';
import { collectTextNodes } from './detect.js';
import { translateCaptionText } from './translate.js';
import * as R from './render.js';

const CONTAINER = '.ytp-caption-window-container';
const isJa = (lang) => /^ja(-|$)/i.test(lang || '');

export const onYouTube = () => /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);

function ytRequest(op, extra = {}) {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => { window.removeEventListener('fgn-yt-res', h); resolve(null); }, 1500);
    const h = (e) => {
      let d; try { d = JSON.parse(e.detail); } catch { return; }
      if (d.id !== id) return;
      clearTimeout(timer); window.removeEventListener('fgn-yt-res', h); resolve(d);
    };
    window.addEventListener('fgn-yt-res', h);
    window.dispatchEvent(new CustomEvent('fgn-yt-req', { detail: JSON.stringify({ id, op, ...extra }) }));
  });
}

/** json3 timed-text -> unique caption strings (per line and for adjacent-event joins) that contain kanji. */
export function parseJson3(data) {
  const events = (data && data.events) || [];
  const texts = [];
  for (const ev of events) {
    if (!ev.segs) continue;
    const t = ev.segs.map((s) => s.utf8 || '').join('');
    texts.push(t);
  }
  const out = new Set();
  const norm = (s) => s.replace(/\u200b/g, '').trim();
  texts.forEach((t, i) => {
    for (const line of t.split('\n')) { const n = norm(line); if (n && hasKanji(n)) out.add(n); }
    // Auto-captions are re-flowed across events: also cache short adjacent joins.
    for (let k = 1; k <= 2 && i + k < texts.length; k++) {
      const j = norm(texts.slice(i, i + k + 1).join('').replace(/\n/g, ''));
      if (j && j.length <= 80 && hasKanji(j)) out.add(j);
    }
  });
  return [...out];
}

export class YouTubeCaptions {
  constructor(getSettings, controller) {
    this.getSettings = getSettings;
    this.controller = controller;
    this.container = null;
    this.mo = null;
    this.poll = null;
    this.videoId = null;
    this.prefetchState = 'idle'; // idle | loading | ready | unavailable
    this.prefetchCount = 0;
    this.pending = new Set();
    this.raf = 0;
    this.done = new WeakMap();
    this.captionOrig = new WeakMap();
  }

  get s() { return this.getSettings(); }
  mode() { return this.s.ytMode === 'inherit' ? this.s.displayMode : this.s.ytMode; }

  start() {
    this.stop();
    this.poll = setInterval(() => this.tick(), 1000);
    window.addEventListener('yt-navigate-finish', this.onNav);
    this.tick();
  }

  stop() {
    clearInterval(this.poll); this.poll = null;
    if (this.mo) this.mo.disconnect();
    this.mo = null; this.container = null;
    window.removeEventListener('yt-navigate-finish', this.onNav);
    this.sweepRestore(); // restore caption nodes only; page text is the controller's job
    this.prefetchState = 'idle'; this.videoId = null;
  }

  sweepRestore() {
    document.querySelectorAll(CONTAINER + ' .fgn-wrap').forEach((w) => {
      const t = R.sourceTextOfWrapper(w);
      if (t !== null) { const prev = w.previousSibling; if (prev && prev.nodeType === 3) R.restoreTextNode(prev); }
    });
    document.querySelectorAll(CONTAINER + ' .ytp-caption-segment').forEach((seg) => {
      const walk = (node) => {
        if (node.nodeType === 3) {
          const orig = this.captionOrig.get(node);
          if (orig) node.nodeValue = orig;
        } else for (const c of node.childNodes) walk(c);
      };
      walk(seg);
    });
  }

  onNav = () => { this.videoId = null; this.prefetchState = 'idle'; };

  tick() {
    const c = document.querySelector(CONTAINER);
    if (c !== this.container) {
      if (this.mo) this.mo.disconnect();
      this.container = c;
      if (c) {
        this.mo = new MutationObserver((recs) => this.onMutations(recs));
        this.mo.observe(c, { childList: true, subtree: true, characterData: true });
        this.collect(c);
      }
    }
    if (!this.s.ytAuto && Date.now() - (this.lastActive || 0) > 2000) { this.lastActive = Date.now(); this.refreshActive(); }
    const vid = new URL(location.href).searchParams.get('v') || (location.pathname.match(/\/(?:embed|shorts)\/([\w-]{6,})/) || [])[1] || '';
    if (c && vid && vid !== this.videoId && this.s.ytPrefetch) { this.videoId = vid; this.prefetch(vid); }
    else if (vid && vid !== this.videoId) this.videoId = vid;
  }

  wantsTranslate() { return siteTranslateAllowed(this.s, location.hostname); }

  collectCaptionText(root) {
    const out = collectTextNodes(root);
    if (!this.wantsTranslate() || !root) return out;
    const extra = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = node.nodeValue;
        if (t && looksEnglish(t) && !hasKanji(t)) extra.push(node);
        return;
      }
      if (node.nodeType === 1 || node.nodeType === 11) for (const c of node.childNodes) walk(c);
    };
    walk(root);
    return out.concat(extra);
  }

  collect(root) {
    for (const n of this.collectCaptionText(root)) this.pending.add(n);
    this.schedule();
  }

  onMutations(records) {
    for (const rec of records) {
      if (rec.type === 'characterData') {
        const n = rec.target;
        if (R.isRendered(n)) { if (!n.nodeValue) continue; R.restoreTextNode(n); }
        this.pending.add(n);
      } else {
        for (const n of rec.removedNodes) if (n.nodeType === 3) R.cleanupRemoved(n);
        for (const n of rec.addedNodes) {
          if (n.nodeType === 1 && n.classList.contains('fgn-wrap')) continue;
          for (const t of this.collectCaptionText(n)) this.pending.add(t);
        }
      }
    }
    this.schedule();
  }

  schedule() {
    if (this.raf || !this.pending.size) return;
    // Run in a microtask-ish frame: sync cache hits are rendered before the next paint.
    this.raf = 1;
    queueMicrotask(() => { this.raf = 0; this.flush(); });
  }

  flush() {
    const misses = [];
    const english = [];
    for (const n of this.pending) {
      this.pending.delete(n);
      const text = n.nodeValue;
      if (!n.isConnected || !text || R.isRendered(n)) continue;
      if (!hasKanji(text)) {
        if (this.wantsTranslate() && looksEnglish(text) && this.captionOrig.get(n) !== text) english.push([n, text]);
        continue;
      }
      const hit = engine.peek(text);
      if (hit) { this.render(n, hit); continue; }
      misses.push([n, text]);
    }
    if (this.mo) this.mo.takeRecords();
    if (english.length) {
      Promise.all(english.map(([, t]) => translateCaptionText(t))).then((jas) => {
        english.forEach(([n, t], i) => {
          if (!n.isConnected || n.nodeValue !== t || !jas[i]) return;
          this.captionOrig.set(n, t);
          n.nodeValue = jas[i];
          if (hasKanji(jas[i]) && this.s.furigana) {
            const hit = engine.peek(jas[i]);
            if (hit) this.render(n, hit);
            else engine.process([jas[i]], { cache: this.s.cacheEnabled }).then((res) => {
              if (n.isConnected && n.nodeValue === jas[i] && res[0]) this.render(n, res[0]);
            }).catch(() => {});
          }
        });
        if (this.mo) this.mo.takeRecords();
      }).catch(() => {});
    }
    if (misses.length) {
      engine.process(misses.map((m) => m[1]), { cache: this.s.cacheEnabled }).then((res) => {
        misses.forEach(([n, t], i) => { if (n.isConnected && n.nodeValue === t && res[i]) this.render(n, res[i]); });
        if (this.mo) this.mo.takeRecords();
      }).catch(() => {});
    }
  }

  render(node, items) {
    // Auto-generated captions only if the user allows it.
    if (!this.s.ytAuto && this.isAutoTrack()) return;
    R.applyToTextNode(node, items, this.mode(), 'yt');
  }

  isAutoTrack() { return this.activeKind === 'asr'; }

  async refreshActive() {
    const info = await ytRequest('tracks');
    if (info && info.ok) this.activeKind = info.active ? info.active.kind : '';
  }

  rerender() { R.rerenderAll((ctx) => (ctx === 'yt' ? this.mode() : this.controller.settings.displayMode)); }

  // ---- full-track prefetch -------------------------------------------------------------------
  async prefetch(vid) {
    this.prefetchState = 'loading'; this.prefetchCount = 0;
    try {
      const info = await ytRequest('tracks');
      if (!info || !info.ok) { this.prefetchState = 'unavailable'; return; }
      const ja = info.tracks.filter((t) => isJa(t.lang));
      this.activeKind = info.active && info.active.kind;
      if (!ja.length) { this.prefetchState = 'unavailable'; return; }
      const manual = ja.find((t) => t.kind !== 'asr');
      const auto = ja.find((t) => t.kind === 'asr');
      // Prefer an uploaded/professional track: switch to it if an auto track is currently displayed.
      if (this.s.ytPreferManual && manual && info.active && isJa(info.active.lang) && info.active.kind === 'asr') {
        await ytRequest('setTrack', { lang: manual.lang, kind: '' });
        this.activeKind = '';
      }
      const activeMatch = info.active && ja.find((t) => t.lang === info.active.lang && (t.kind || '') === (info.active.kind || ''));
      const chosen = (this.s.ytPreferManual && manual) || activeMatch || manual || auto;
      const data = await this.fetchTrack(vid, chosen);
      if (!data) { this.prefetchState = 'unavailable'; return; }
      const texts = parseJson3(data);
      if (!texts.length) { this.prefetchState = 'unavailable'; return; }
      this.prefetchState = 'loading';
      const size = 60;
      for (let i = 0; i < texts.length; i += size) {
        if (this.videoId !== vid) return; // navigated away
        await engine.process(texts.slice(i, i + size), { cache: this.s.cacheEnabled });
        this.prefetchCount = Math.min(texts.length, i + size);
        await new Promise((r) => setTimeout(r, 30));
      }
      this.prefetchState = 'ready';
    } catch { this.prefetchState = 'unavailable'; }
  }

  /** Try (1) the player's own timedtext request (carries any required tokens), (2) the track baseUrl. */
  async fetchTrack(vid, track) {
    const urls = [];
    try {
      const seen = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/api/timedtext') && u.includes('v=' + vid));
      for (const u of seen.reverse()) {
        const url = new URL(u);
        if (track && url.searchParams.get('lang') && url.searchParams.get('lang') !== track.lang) continue;
        url.searchParams.set('fmt', 'json3');
        urls.push(url.toString());
      }
    } catch {}
    if (track && track.baseUrl) { const u = new URL(track.baseUrl, location.href); u.searchParams.set('fmt', 'json3'); urls.push(u.toString()); }
    for (const u of urls) {
      try {
        const r = await fetch(u, { credentials: 'same-origin' });
        if (!r.ok) continue;
        const body = await r.text();
        if (!body) continue;
        const data = JSON.parse(body);
        if (data.events && data.events.length) return data;
      } catch {}
    }
    return null;
  }

  status() { return { track: this.prefetchState, prefetched: this.prefetchCount, container: !!this.container }; }
}
