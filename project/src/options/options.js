import { DEFAULTS, getSettings, patchSettings, resetSettings, onSettingsChanged } from '../shared/settings.js';
import { applyStyleVars } from '../content/style.js';

const SECTIONS = [
  { id: 'appearance', title: 'Appearance', preview: true, items: [
    { key: 'displayMode', type: 'select', label: 'Display mode', hint: 'Ruby keeps the kanji; replacement swaps kanji words for hiragana.', options: [['ruby', 'Ruby (hiragana above kanji)'], ['replace', 'Replace kanji with hiragana']] },
    { key: 'replaceReveal', type: 'select', label: 'Reveal original text', hint: 'Replacement mode only.', options: [['alt', 'Hold Alt'], ['hover', 'Hover a word'], ['off', 'Never']], when: (s) => s.displayMode === 'replace' },
    { key: 'colorMode', type: 'select', label: 'Furigana colour', options: [['auto', 'Automatic (match surrounding text)'], ['custom', 'Custom']] },
    { key: 'colorLight', type: 'color', label: 'Colour on light websites', when: (s) => s.colorMode === 'custom' },
    { key: 'colorDark', type: 'color', label: 'Colour on dark websites', when: (s) => s.colorMode === 'custom' },
    { key: 'sizePct', type: 'range', label: 'Furigana size', hint: 'Relative to the text it annotates.', min: 40, max: 100, step: 1, unit: '%' },
    { key: 'spacing', type: 'range', label: 'Vertical spacing', hint: 'Lift the reading away from the kanji.', min: -2, max: 8, step: 1, unit: 'px' },
    { key: 'fontFamily', type: 'select', label: 'Font', options: [['inherit', 'Same as page'], ['sans', 'Sans-serif'], ['serif', 'Serif / Mincho'], ['rounded', 'Rounded'], ['mono', 'Monospace'], ['custom', 'Custom…']] },
    { key: 'customFont', type: 'text', label: 'Custom font family', hint: 'CSS font-family value, e.g. "BIZ UDPGothic", sans-serif', when: (s) => s.fontFamily === 'custom' },
    { key: 'fontWeight', type: 'select', label: 'Font weight', options: [['inherit', 'Same as page'], ['400', 'Regular'], ['500', 'Medium'], ['700', 'Bold']] },
    { key: 'align', type: 'select', label: 'Alignment', options: [['center', 'Centre'], ['start', 'Start'], ['space-between', 'Spread to edges'], ['space-around', 'Spread evenly']] },
    { key: 'rtShadow', type: 'toggle', label: 'Subtle text shadow' },
    { key: 'rtBackground', type: 'toggle', label: 'Subtle background' },
  ] },
  { id: 'youtube', title: 'YouTube', items: [
    { key: 'ytEnabled', type: 'toggle', label: 'Enable subtitle processing' },
    { key: 'ytAuto', type: 'toggle', label: 'Process automatically generated captions' },
    { key: 'ytPreferManual', type: 'toggle', label: 'Prefer pre-generated captions when available', hint: 'If an uploaded Japanese track exists, switch from auto-generated captions to it.' },
    { key: 'ytPrefetch', type: 'toggle', label: 'Pre-process the whole caption track', hint: 'Tries to fetch the full timed-text track so furigana is ready before each line. Falls back to live processing if YouTube does not provide it.' },
    { key: 'ytPauseOnLookup', type: 'toggle', label: 'Pause video while the dictionary is open' },
    { key: 'ytMode', type: 'select', label: 'Subtitle display mode', options: [['inherit', 'Same as pages'], ['ruby', 'Ruby'], ['replace', 'Replace with hiragana']] },
    { key: 'ytSizePct', type: 'range', label: 'Subtitle furigana size', min: 40, max: 100, step: 1, unit: '%' },
    { key: 'ytColorMode', type: 'select', label: 'Subtitle furigana colour', options: [['inherit', 'Match subtitle text'], ['custom', 'Custom']] },
    { key: 'ytColor', type: 'color', label: 'Custom colour', when: (s) => s.ytColorMode === 'custom' },
  ] },
  { id: 'dictionary', title: 'Dictionary', items: [
    { key: 'dictEnabled', type: 'toggle', label: 'Enable word definitions' },
    { key: 'dictClick', type: 'select', label: 'Click behaviour', hint: 'Links, buttons and form fields are never intercepted by plain clicks.', options: [['click', 'Click a word'], ['alt', 'Alt + click'], ['off', 'Disabled']] },
    { key: 'dictSelect', type: 'toggle', label: 'Open when highlighting Japanese text', hint: 'A word opens its definition. A phrase or sentence opens a full breakdown with translation, structure and particles.' },
    { key: 'dictShortcutEnabled', type: 'toggle', label: 'Keyboard shortcut' },
    { key: 'dictShortcut', type: 'shortcut', label: 'Shortcut', hint: 'Looks up the selection, or the word under the pointer.', when: (s) => s.dictShortcutEnabled },
    { key: 'theme', type: 'select', label: 'Panel & settings theme', options: [['auto', 'Match system'], ['light', 'Light'], ['dark', 'Dark']] },
  ] },
  { id: 'performance', title: 'Performance', items: [
    { key: 'cacheEnabled', type: 'toggle', label: 'Cache processed text', hint: 'Stored in this browser (IndexedDB). Never uploaded.' },
    { key: 'batchSize', type: 'range', label: 'Processing batch size', min: 10, max: 200, step: 10, unit: '' },
    { key: 'dynamic', type: 'toggle', label: 'Detect dynamically loaded content' },
    { key: 'visibleOnly', type: 'toggle', label: 'Process visible content only', hint: 'Off-screen text is handled once it is about to scroll into view.' },
    { key: 'debounceMs', type: 'range', label: 'Mutation debounce', min: 0, max: 600, step: 20, unit: ' ms' },
  ] },
  { id: 'general', title: 'General', items: [
    { key: 'enabled', type: 'toggle', label: 'Enable globally' },
    { key: 'furigana', type: 'toggle', label: 'Show furigana' },
    { key: 'excludedSites', type: 'sites', label: 'Excluded sites', hint: 'One domain per line. Subdomains are included.' },
  ] },
  { id: 'translation', title: 'Translation', items: [
    { key: 'translateEnabled', type: 'toggle', label: 'Translate English pages into Japanese', hint: 'Uses Chrome\'s built-in translator when available. Furigana is applied to the Japanese afterwards.' },
    { key: 'translateMode', type: 'select', label: 'Website mode', hint: 'The disallowlist always wins. Hostname matching includes subdomains.', options: [['all', 'Translate every site except the disallowlist'], ['allowlist', 'Translate only sites on the allowlist']] },
    { key: 'translateAllowlist', type: 'sites', label: 'Allowlist', hint: 'One domain per line, e.g. youtube.com. Used when website mode is allowlist.', when: (s) => s.translateMode === 'allowlist' },
    { key: 'translateDisallowlist', type: 'sites', label: 'Disallowlist', hint: 'These sites are never translated automatically. Subdomains are included.' },
  ] },
];

const $ = (s, r = document) => r.querySelector(s);
let settings;
const rows = [];

function setTheme() { if (settings.theme !== 'auto') document.documentElement.setAttribute('data-theme', settings.theme); else document.documentElement.removeAttribute('data-theme'); }

function control(item) {
  const wrap = document.createElement('div'); wrap.className = 'ctl';
  const v = () => settings[item.key];
  let input, valEl;
  const save = (val) => patchSettings({ [item.key]: val });
  switch (item.type) {
    case 'toggle': {
      wrap.innerHTML = '<span class="switch"><input type="checkbox"><span class="track"></span></span>';
      input = $('input', wrap); input.addEventListener('change', () => save(input.checked));
      wrap.sync = () => { input.checked = !!v(); }; break; }
    case 'select': {
      input = document.createElement('select');
      for (const [val, label] of item.options) input.add(new Option(label, val));
      input.addEventListener('change', () => save(input.value)); wrap.append(input);
      wrap.sync = () => { input.value = String(v()); }; break; }
    case 'range': {
      input = document.createElement('input'); input.type = 'range'; input.min = item.min; input.max = item.max; input.step = item.step;
      valEl = document.createElement('span'); valEl.className = 'val';
      input.addEventListener('input', () => { valEl.textContent = input.value + item.unit; });
      input.addEventListener('change', () => save(Number(input.value))); wrap.append(input, valEl);
      wrap.sync = () => { input.value = v(); valEl.textContent = v() + item.unit; }; break; }
    case 'color': {
      input = document.createElement('input'); input.type = 'color';
      input.addEventListener('change', () => save(input.value)); wrap.append(input);
      wrap.sync = () => { input.value = v(); }; break; }
    case 'text': {
      input = document.createElement('input'); input.type = 'text'; input.style.width = '240px';
      input.addEventListener('change', () => save(input.value.trim())); wrap.append(input);
      wrap.sync = () => { input.value = v() || ''; }; break; }
    case 'sites': {
      input = document.createElement('textarea'); input.spellcheck = false; input.placeholder = 'example.com';
      input.addEventListener('change', () => save(input.value.split(/\s+/).map((x) => x.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean)));
      wrap.append(input); wrap.sync = () => { if (document.activeElement !== input) input.value = (v() || []).join('\n'); }; break; }
    case 'shortcut': {
      input = document.createElement('button'); input.className = 'btn shortcut'; input.type = 'button';
      input.addEventListener('click', () => {
        input.textContent = 'Press keys…';
        const h = (e) => {
          e.preventDefault(); e.stopPropagation();
          if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
          if (e.key === 'Escape') { document.removeEventListener('keydown', h, true); wrap.sync(); return; }
          const parts = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(Boolean);
          if (!parts.length) return; // require a modifier so normal typing never triggers lookups
          parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
          document.removeEventListener('keydown', h, true); save(parts.join('+'));
        };
        document.addEventListener('keydown', h, true);
      });
      wrap.append(input); wrap.sync = () => { input.textContent = v() || 'Not set'; }; break; }
  }
  return wrap;
}

function build() {
  const nav = $('#nav'); const host = $('#sections');
  for (const sec of SECTIONS) {
    const a = document.createElement('a'); a.href = '#' + sec.id; a.textContent = sec.title; a.dataset.id = sec.id; nav.append(a);
    const g = document.createElement('section'); g.className = 'group'; g.id = sec.id;
    g.innerHTML = `<h2>${sec.title}</h2><div class="card"></div>`;
    const card = $('.card', g);
    if (sec.preview) {
      card.insertAdjacentHTML('beforeend', `<div class="preview" id="preview"><span class="small">Preview</span>
        <div id="rb"><ruby class="fgn-ruby">今日<rp>(</rp><rt>きょう</rt><rp>)</rp></ruby>は<ruby class="fgn-ruby">学校<rp>(</rp><rt>がっこう</rt><rp>)</rp></ruby>に<ruby class="fgn-ruby">行<rp>(</rp><rt>い</rt><rp>)</rp></ruby>きます。</div>
        <div id="rep" hidden><span class="fgn-rep"><span class="fgn-rep-r">きょう</span></span>は <span class="fgn-rep"><span class="fgn-rep-r">がっこう</span></span>に <span class="fgn-rep"><span class="fgn-rep-r">い</span></span>きます。</div></div>`);
    }
    for (const item of sec.items) {
      const row = document.createElement('div'); row.className = 'item';
      row.innerHTML = `<div class="lbl"></div>${item.hint ? '<div class="hint"></div>' : ''}`;
      $('.lbl', row).textContent = item.label; if (item.hint) $('.hint', row).textContent = item.hint;
      const c = control(item); row.append(c);
      card.append(row); rows.push({ item, row, c });
    }
    if (sec.id === 'general') {
      card.insertAdjacentHTML('beforeend', `<div class="actions"><button class="btn danger" id="reset">Reset settings</button><button class="btn" id="clear">Clear text cache</button></div>`);
    }
    if (sec.id === 'translation') {
      card.insertAdjacentHTML('beforeend', `<div class="actions"><button class="btn" id="prep-tr">Download translation model</button><span class="hint" id="tr-status">Checking translator…</span></div>`);
    }
    host.append(g);
  }
  $('#reset').addEventListener('click', async () => { if (confirm('Reset all settings to their defaults?')) await resetSettings(); });
  $('#clear').addEventListener('click', () => {
    chrome.runtime.sendMessage({ target: 'offscreen', payload: { op: 'clearCache' } }, () => { void chrome.runtime.lastError; $('#clear').textContent = 'Cache cleared'; setTimeout(() => ($('#clear').textContent = 'Clear text cache'), 1500); });
  });
  const paintTranslator = async () => {
    const el = $('#tr-status');
    if (!el) return;
    try {
      if ('Translator' in self) {
        const availability = await Translator.availability({ sourceLanguage: 'en', targetLanguage: 'ja' });
        el.textContent = availability === 'available' ? 'Built-in translator is ready.' : availability === 'downloadable' ? 'Built-in translator needs a one-time download.' : 'Built-in translator: ' + availability;
        return;
      }
      el.textContent = 'Built-in translator is not available in this browser. A free fallback will be used.';
    } catch { el.textContent = 'Could not check the translator.'; }
  };
  $('#prep-tr').addEventListener('click', async () => {
    const btn = $('#prep-tr');
    btn.textContent = 'Preparing…';
    try {
      if ('Translator' in self) {
        await Translator.create({
          sourceLanguage: 'en', targetLanguage: 'ja',
          monitor(m) { m.addEventListener('downloadprogress', (e) => { btn.textContent = 'Downloading ' + Math.round(e.loaded * 100) + '%'; }); },
        });
        try { await Translator.create({ sourceLanguage: 'ja', targetLanguage: 'en' }); } catch {}
      }
      await new Promise((resolve) => chrome.runtime.sendMessage({ type: 'ensureEngine' }, () => { void chrome.runtime.lastError; resolve(); }));
      await new Promise((resolve) => chrome.runtime.sendMessage({ target: 'offscreen', payload: { op: 'prepareTranslator' } }, () => { void chrome.runtime.lastError; resolve(); }));
      btn.textContent = 'Translator ready';
    } catch (e) {
      btn.textContent = 'Download translation model';
      $('#tr-status').textContent = String(e && e.message || e);
    }
    paintTranslator();
  });
  paintTranslator();
  const links = [...nav.querySelectorAll('a')];
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) links.forEach((l) => l.classList.toggle('on', l.dataset.id === e.target.id)); }), { rootMargin: '-20% 0px -70% 0px' });
  document.querySelectorAll('section.group').forEach((s) => io.observe(s));
}

function paint() {
  setTheme();
  for (const { item, row, c } of rows) { c.sync(); row.hidden = item.when ? !item.when(settings) : false; }
  applyStyleVars(settings); // drives the live preview through the same CSS variables the pages use
  const rep = settings.displayMode === 'replace';
  $('#rb').hidden = rep;
  $('#rep').hidden = !rep;
}

(async function init() {
  settings = await getSettings();
  build(); paint();
  onSettingsChanged((s) => { settings = s; paint(); });
  chrome.runtime.sendMessage({ type: 'ensureEngine' }, () => void chrome.runtime.lastError);
})();
