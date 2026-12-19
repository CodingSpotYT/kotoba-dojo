// Click / selection / keyboard-shortcut dictionary with a floating panel in a Shadow DOM.
import { engine } from './engine-client.js';
import { translator } from './translate-client.js';
import { hasJapanese } from '../shared/kana.js';
import * as R from './render.js';

const PANEL_CSS = `
:host { all: initial; }
.panel { position: fixed; z-index: 2147483647; width: 420px; max-width: calc(100vw - 16px); max-height: min(78vh, 580px);
  overflow: auto; box-sizing: border-box; padding: 20px 22px 18px; border-radius: 12px; border: 1px solid var(--bd);
  background: var(--bg); color: var(--fg); box-shadow: 0 8px 28px rgba(0,0,0,.22); font: 13.5px/1.55 system-ui, "Noto Sans JP", "Hiragino Sans", sans-serif; }
.panel { --bg:#fbfaf7; --fg:#1d1b19; --mut:#6d6760; --bd:#ddd8cf; --ac:#b3261e; --chip:#efebe3; }
.dark { --bg:#1c1d1f; --fg:#ece9e3; --mut:#9b968d; --bd:#34353a; --ac:#ff9d94; --chip:#2a2b2f; }
.head { display:flex; align-items:flex-start; gap:10px; margin-bottom: 4px; }
.word { font-size: 24px; font-weight: 600; line-height: 1.3; }
.read { color: var(--ac); font-size: 15px; margin-top: 4px; }
.x { margin-left:auto; border:0; background:transparent; color:var(--mut); font-size:20px; cursor:pointer; line-height:1; padding:4px 6px; border-radius:4px; }
.x:hover { background: var(--chip); color: var(--fg); }
.entry { border-top: 1px solid var(--bd); margin-top: 14px; padding-top: 12px; }
.entry:first-of-type { border-top: 0; margin-top: 10px; padding-top: 0; }
.forms { color: var(--mut); font-size: 12.5px; margin-bottom: 8px; }
.sense { margin: 6px 0; }
.pos { display:inline-block; font-size: 10.5px; padding: 1px 7px; border-radius: 999px; background: var(--chip); color: var(--mut); margin-right: 4px; vertical-align: 1px; }
.n { color: var(--mut); margin-right: 4px; }
.ex { margin-top: 10px; padding: 8px 0 2px 10px; border-left: 2px solid var(--bd); color: var(--mut); font-size: 13px; line-height: 1.55; }
.ex b { color: var(--fg); font-weight: 500; }
.none { color: var(--mut); padding: 10px 0 4px; }
.more { border:0; background:none; color: var(--ac); cursor:pointer; padding: 8px 0 2px; font: inherit; font-size:12.5px; }
.sec { margin-top: 14px; }
.sec h3 { margin: 0 0 6px; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: var(--mut); font-weight: 600; }
.tr { font-size: 15px; line-height: 1.5; }
.phr { display:flex; flex-wrap:wrap; gap:6px; }
.chip { background: var(--chip); border-radius: 8px; padding: 6px 8px; min-width: 0; }
.chip b { display:block; font-weight: 600; }
.chip span { display:block; color: var(--mut); font-size: 11.5px; }
.tok { border-top: 1px solid var(--bd); padding: 8px 0; }
.tok:first-child { border-top: 0; padding-top: 0; }
.tok .sf { font-size: 16px; font-weight: 600; }
.tok .rd { color: var(--ac); margin-left: 8px; font-size: 13px; }
.tok .meta { color: var(--mut); font-size: 12px; margin-top: 2px; }
.tok .gl { margin-top: 3px; }
`;

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class DictionaryUI {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.host = null; this.root = null; this.panel = null;
    this.mouse = { x: 0, y: 0 };
    this.pausedVideo = null;
    this.seq = 0;
    this.bound = false;
  }
  get s() { return this.getSettings(); }

  start() {
    if (this.bound) return;
    this.bound = true;
    document.addEventListener('click', this.onClick, true);
    document.addEventListener('mouseup', this.onMouseUp, true);
    document.addEventListener('keydown', this.onKeyDown, true);
    document.addEventListener('mousemove', this.onMove, { passive: true, capture: true });
    document.addEventListener('mousedown', this.onDown, true);
  }
  stop() {
    this.bound = false;
    document.removeEventListener('click', this.onClick, true);
    document.removeEventListener('mouseup', this.onMouseUp, true);
    document.removeEventListener('keydown', this.onKeyDown, true);
    document.removeEventListener('mousemove', this.onMove, true);
    document.removeEventListener('mousedown', this.onDown, true);
    this.close();
    if (this.host) { this.host.remove(); this.host = null; }
  }

  onMove = (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; };
  inPanel = (e) => this.host && e.composedPath().includes(this.host);
  onDown = (e) => { if (this.panel && !this.inPanel(e)) this.close(); };

  // ---- triggers ----------------------------------------------------------------------------------
  onClick = async (e) => {
    const s = this.s;
    if (!s.dictEnabled || s.dictClick === 'off' || e.button !== 0 || this.inPanel(e)) return;
    if (s.dictClick === 'alt' && !e.altKey) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return; // user is selecting/copying
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (!e.altKey && target.closest('a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[contenteditable="true"]')) return;
    const word = await this.wordAt(e.clientX, e.clientY, target);
    if (!word) return;
    const inCaption = !!target.closest('.ytp-caption-window-container');
    if (inCaption) { e.stopPropagation(); e.preventDefault(); }
    this.show(word, { x: e.clientX, y: e.clientY }, inCaption);
  };

  onMouseUp = (e) => {
    const s = this.s;
    if (!s.dictEnabled || this.inPanel(e)) return;
    setTimeout(async () => {
      const sel = window.getSelection();
      const text = sel ? sel.toString().trim() : '';
      const picked = selectedJapanese(sel) || text;
      if (!picked || picked.length > 400 || !hasJapanese(picked)) return;
      if (!s.dictSelect) {
        try {
          const br = await engine.breakdown(picked);
          if (!br || br.wordLike) return; // single-word copy stays uninterrupted unless selection lookup is on
        } catch { return; }
      }
      let rect = null;
      try { rect = sel.getRangeAt(0).getBoundingClientRect(); } catch {}
      this.show({ kind: 'text', text: picked }, rect ? { x: rect.left, y: rect.bottom } : this.mouse, false);
    }, 10);
  };

  onKeyDown = async (e) => {
    const s = this.s;
    if (e.key === 'Escape' && this.panel) { this.close(); return; }
    if (!s.dictEnabled || !s.dictShortcutEnabled || !comboMatches(s.dictShortcut, e)) return;
    const t = e.target;
    if (t instanceof Element && t.closest('input,textarea,select,[contenteditable="true"]')) return;
    e.preventDefault();
    const sel = window.getSelection();
    const text = selectedJapanese(sel) || (sel ? sel.toString().trim() : '');
    if (text && hasJapanese(text)) { this.show({ kind: 'text', text }, this.mouse, false); return; }
    const el = document.elementFromPoint(this.mouse.x, this.mouse.y);
    const word = el && (await this.wordAt(this.mouse.x, this.mouse.y, el));
    if (word) this.show(word, this.mouse, !!(el && el.closest('.ytp-caption-window-container')));
  };

  // ---- word resolution ---------------------------------------------------------------------------
  async wordAt(x, y, target) {
    const tok = target.closest && target.closest('.fgn-tok');
    if (tok) return { kind: 'token', surface: tok.getAttribute('data-s'), basic: tok.getAttribute('data-b'), reading: tok.getAttribute('data-r') };
    let node = null, offset = 0;
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; offset = p.offset; } }
    else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; offset = r.startOffset; } }
    if (!node || node.nodeType !== 3) return null;
    let text = node.nodeValue;
    const wrapper = node.parentElement && node.parentElement.closest('.fgn-wrap');
    if (wrapper) {
      const src = R.sourceTextOfWrapper(wrapper);
      if (src === null) return null;
      offset = R.sourceOffsetWithin(wrapper, node, offset);
      text = src;
    }
    // Make sure the pointer is really over the character (caret APIs snap to the nearest one).
    if (!hasJapanese(text[offset] || '')) { if (offset > 0 && hasJapanese(text[offset - 1])) offset -= 1; else return null; }
    return { kind: 'at', text, offset };
  }

  async resolve(word) {
    if (word.kind === 'token') return engine.lookupToken({ surface: word.surface, basic: word.basic, reading: word.reading });
    if (word.kind === 'at') return engine.lookupAt(word.text, word.offset);
    return engine.lookupText(word.text);
  }

  // ---- panel -------------------------------------------------------------------------------------
  ensureHost() {
    if (this.host && this.host.isConnected) return;
    this.host = document.createElement('div');
    this.host.id = 'fgn-dict-host';
    this.host.setAttribute('data-fgn-skip', '');
    this.root = this.host.attachShadow({ mode: 'open' });
    try { const sheet = new CSSStyleSheet(); sheet.replaceSync(PANEL_CSS); this.root.adoptedStyleSheets = [sheet]; }
    catch { const st = document.createElement('style'); st.textContent = PANEL_CSS; this.root.append(st); }
    (document.documentElement).append(this.host);
  }

  isDark() {
    const t = this.s.theme;
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return matchMedia('(prefers-color-scheme: dark)').matches;
  }

  async show(word, pos, inVideo) {
    const my = ++this.seq;
    if (inVideo && this.s.ytPauseOnLookup) {
      const v = document.querySelector('video');
      if (v && !v.paused) { v.pause(); this.pausedVideo = v; }
    }
    if (word.kind === 'text') {
      let br;
      try { br = await engine.breakdown(word.text); } catch { br = null; }
      if (my !== this.seq) return;
      if (br && !br.wordLike) { this.renderBreakdown(br, pos); return; }
      if (br && br.word && br.word.entries && br.word.entries.length) { this.render(br.word, pos); return; }
    }
    let res;
    try { res = await this.resolve(word); } catch { return; }
    if (my !== this.seq || !res || !res.entries || !res.entries.length) { if (my === this.seq && word.kind === 'text') this.render({ entries: [], surface: word.text }, pos); return; }
    this.render(res, pos);
  }

  render(res, pos) {
    this.ensureHost();
    this.root.querySelectorAll('.panel').forEach((p) => p.remove());
    const panel = document.createElement('div');
    panel.className = 'panel' + (this.isDark() ? ' dark' : '');
    const first = res.entries[0];
    const head = res.surface || res.term || '';
    const reading = res.reading || (first && first.kana[0]) || '';
    let html = `<div class="head"><div><div class="word">${esc(head)}</div>${reading && reading !== head ? `<div class="read">${esc(reading)}</div>` : ''}</div><button class="x" title="Close (Esc)" aria-label="Close">×</button></div>`;
    if (!res.entries.length) html += `<div class="none">No dictionary entry found.</div>`;
    res.entries.forEach((e, ei) => {
      const forms = [...e.kanji, ...e.kana.filter((k) => !e.kanji.includes(k))].join('・');
      html += `<div class="entry" ${ei >= 2 ? 'hidden data-more' : ''}><div class="forms">${esc(forms)}${e.kanji.length ? ` 【${esc(e.kana[0])}】` : ''}</div>`;
      e.senses.forEach((sn, i) => {
        html += `<div class="sense"><span class="n">${i + 1}.</span>${sn.pos.slice(0, 2).map((p) => `<span class="pos">${esc(p.replace(/\s*\(.*$/, ''))}</span>`).join('')}${esc(sn.gloss.join('; '))}</div>`;
      });
      if (e.example) html += `<div class="ex"><b>${esc(e.example.ja)}</b><br>${esc(e.example.en)}</div>`;
      html += `</div>`;
    });
    if (res.entries.length > 2) html += `<button class="more">Show ${res.entries.length - 2} more</button>`;
    panel.innerHTML = html;
    this.root.append(panel);
    this.panel = panel;
    panel.querySelector('.x').addEventListener('click', () => this.close());
    const more = panel.querySelector('.more');
    if (more) more.addEventListener('click', () => { panel.querySelectorAll('[data-more]').forEach((e) => e.removeAttribute('hidden')); more.remove(); });
    this.place(panel, pos);
  }

  renderBreakdown(br, pos) {
    this.ensureHost();
    this.root.querySelectorAll('.panel').forEach((p) => p.remove());
    const panel = document.createElement('div');
    panel.className = 'panel' + (this.isDark() ? ' dark' : '');
    const phrases = (br.phrases || []).map((p) => `<div class="chip"><b>${esc(p.text)}</b><span>${esc(p.reading)} · ${esc(p.role)}</span></div>`).join('');
    const tokens = (br.tokens || []).filter((t) => t.pos !== '記号').map((t) => {
      const gloss = t.gloss && t.gloss.length ? t.gloss.join('; ') : (t.note || '');
      const extra = t.note && t.gloss && t.gloss.length ? `<div class="meta">${esc(t.note)}</div>` : '';
      const base = t.basic && t.basic !== t.surface ? ` · dictionary form ${esc(t.basic)}` : '';
      return `<div class="tok"><div><span class="sf">${esc(t.surface)}</span>${t.reading && t.reading !== t.surface ? `<span class="rd">${esc(t.reading)}</span>` : ''}</div><div class="meta">${esc(t.posLabel)}${base}</div>${gloss ? `<div class="gl">${esc(gloss)}</div>` : ''}${extra}</div>`;
    }).join('');
    panel.innerHTML = `<div class="head"><div><div class="word">${esc(br.text)}</div>${br.reading && br.reading !== br.text ? `<div class="read">${esc(br.reading)}</div>` : ''}</div><button class="x" title="Close (Esc)" aria-label="Close">×</button></div>
      <div class="sec"><h3>Translation</h3><div class="tr" id="tr">Translating…</div></div>
      <div class="sec"><h3>Structure</h3><div class="phr">${phrases || '<div class="none">No structure found.</div>'}</div></div>
      <div class="sec"><h3>Breakdown</h3>${tokens || '<div class="none">No tokens found.</div>'}</div>`;
    this.root.append(panel);
    this.panel = panel;
    panel.querySelector('.x').addEventListener('click', () => this.close());
    this.place(panel, pos);
    const my = this.seq;
    translator.translateToEnglish([br.text]).then((arr) => {
      if (my !== this.seq || this.panel !== panel) return;
      const el = panel.querySelector('#tr');
      if (el) el.textContent = (arr && arr[0]) || 'Translation unavailable.';
      this.place(panel, pos);
    }).catch(() => {
      const el = panel.querySelector('#tr');
      if (el) el.textContent = 'Translation unavailable.';
    });
  }

  place(panel, pos) {
    const w = Math.min(420, innerWidth - 16);
    let left = Math.min(Math.max(8, pos.x - 20), innerWidth - w - 8);
    panel.style.left = left + 'px';
    panel.style.top = '0px';
    const h = panel.offsetHeight;
    let top = pos.y + 16;
    if (top + h > innerHeight - 8) top = Math.max(8, pos.y - h - 16);
    panel.style.top = top + 'px';
  }

  close() {
    this.seq++;
    if (this.panel) { this.panel.remove(); this.panel = null; }
    if (this.pausedVideo) { try { this.pausedVideo.play(); } catch {} this.pausedVideo = null; }
  }
}

function selectedJapanese(sel) {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
  try {
    const frag = sel.getRangeAt(0).cloneContents();
    frag.querySelectorAll('rt, rp, .fgn-sp').forEach((n) => n.remove());
    frag.querySelectorAll('.fgn-rep').forEach((tok) => {
      const orig = tok.querySelector('.fgn-rep-o');
      tok.replaceWith(document.createTextNode(orig ? orig.textContent : tok.textContent));
    });
    return (frag.textContent || '').replace(/\s+/g, ' ').trim();
  } catch {
    return sel.toString().trim();
  }
}

export function comboMatches(combo, e) {
  if (!combo) return false;
  const parts = combo.split('+').map((p) => p.trim().toLowerCase());
  const key = parts.pop();
  const want = { alt: parts.includes('alt'), ctrl: parts.includes('ctrl') || parts.includes('control'), shift: parts.includes('shift'), meta: parts.includes('meta') || parts.includes('cmd') };
  if (!!e.altKey !== want.alt || !!e.ctrlKey !== want.ctrl || !!e.shiftKey !== want.shift || !!e.metaKey !== want.meta) return false;
  const code = (e.code || '').toLowerCase();
  return e.key.toLowerCase() === key || code === 'key' + key || code === key;
}
