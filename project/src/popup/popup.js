import { getSettings, patchSettings, onSettingsChanged, isSiteExcluded, hostMatches, listHasHost, normalizeHost } from '../shared/settings.js';

const $ = (id) => document.getElementById(id);
let settings;
let tab = null;
let host = '';

function applyTheme() { if (settings.theme !== 'auto') document.documentElement.setAttribute('data-theme', settings.theme); else document.documentElement.removeAttribute('data-theme'); }

function paint() {
  applyTheme();
  $('enabled').checked = settings.enabled;
  $('furigana').checked = settings.furigana;
  $('translateEnabled').checked = settings.translateEnabled;
  $('ytEnabled').checked = settings.ytEnabled;
  $('displayMode').value = settings.displayMode;
  $('site').textContent = host || 'This page';
  $('site-on').checked = !!host && !isSiteExcluded(settings, host);
  $('site-on').disabled = !host;
  $('site-notr').checked = !!host && listHasHost(settings.translateDisallowlist, host);
  $('site-notr').disabled = !host;
}

async function refreshStatus() {
  const dot = document.querySelector('.dot'); const text = $('status-text');
  if (!tab || !tab.id || !/^https?:/.test(tab.url || '')) { dot.className = 'dot'; text.textContent = 'Not available on this page.'; return; }
  if (!settings.enabled) { dot.className = 'dot'; text.textContent = 'Extension is off.'; return; }
  if (isSiteExcluded(settings, host)) { dot.className = 'dot'; text.textContent = 'Disabled on ' + host + '.'; return; }
  try {
    const st = await chrome.tabs.sendMessage(tab.id, { type: 'getStatus' });
    const eng = st.engine;
    if (st.translating && st.translator && st.translator.engine === 'unavailable') {
      dot.className = 'dot warn'; text.textContent = 'Translator unavailable. Open Settings to download the model.'; return;
    }
    if (!eng && settings.furigana) { dot.className = 'dot warn'; text.textContent = 'Starting engine…'; return; }
    if (eng && eng.state === 'loading') { dot.className = 'dot warn'; text.textContent = 'Loading Japanese engine (first start takes a few seconds)…'; return; }
    if (eng && eng.state === 'error') { dot.className = 'dot warn'; text.textContent = 'Engine error: ' + eng.error; return; }
    dot.className = 'dot ok';
    let line = `Ready · ${st.page.rendered} text blocks annotated` + (st.page.queued ? ` · ${st.page.queued} queued` : '');
    if (st.translating) line += ` · translated ${st.translate && st.translate.translated || 0}`;
    if (st.youtube && st.youtube.container) line += ` · captions: ${({ ready: 'pre-processed', loading: 'pre-processing…', unavailable: 'live mode', idle: 'live mode' })[st.youtube.track] || 'live mode'}`;
    text.textContent = line;
  } catch { dot.className = 'dot'; text.textContent = 'Reload this tab to activate the extension.'; }
}

async function lookup(q) {
  const out = $('result');
  out.textContent = '…';
  try {
    const res = await new Promise((resolve, reject) => chrome.runtime.sendMessage({ target: 'offscreen', payload: { op: 'lookupText', text: q } }, (r) => (chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(r))));
    if (!res || res.error) throw new Error((res && res.error) || 'no response');
    const r = res.result;
    out.textContent = '';
    if (!r.entries || !r.entries.length) { out.textContent = 'No entry found.'; return; }
    for (const e of r.entries.slice(0, 3)) {
      const box = document.createElement('div'); box.style.marginBottom = '8px';
      const w = document.createElement('div');
      const a = document.createElement('span'); a.className = 'w'; a.textContent = e.kanji[0] || e.kana[0];
      w.append(a);
      if (e.kanji.length) { const b = document.createElement('span'); b.className = 'r'; b.textContent = e.kana[0]; w.append(b); }
      box.append(w);
      e.senses.slice(0, 4).forEach((s, i) => {
        const d = document.createElement('div'); d.className = 's';
        const p = document.createElement('span'); p.className = 'p'; p.textContent = (s.pos[0] || '').replace(/\s*\(.*$/, '');
        d.append(`${i + 1}. `, p, s.gloss.join('; '));
        box.append(d);
      });
      out.append(box);
    }
  } catch (err) { out.textContent = 'Engine is still starting — try again in a moment.'; }
}

async function currentTab() {
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (active && /^https?:/.test(active.url || '')) return active;
  const tabs = await chrome.tabs.query({ lastFocusedWindow: true });
  return tabs.find((t) => /^https?:/.test(t.url || '')) || active || null;
}

async function init() {
  settings = await getSettings();
  tab = await currentTab();
  try { host = new URL(tab.url).hostname; } catch { host = ''; }
  if (!/^https?:/.test((tab && tab.url) || '')) host = '';
  paint(); refreshStatus();
  onSettingsChanged((s) => { settings = s; paint(); refreshStatus(); });
  for (const id of ['enabled', 'furigana', 'ytEnabled', 'translateEnabled']) $(id).addEventListener('change', (e) => patchSettings({ [id]: e.target.checked }));
  $('displayMode').addEventListener('change', (e) => patchSettings({ displayMode: e.target.value }));
  $('site-on').addEventListener('change', async (e) => {
    if (!host) { e.target.checked = false; return; }
    settings = await getSettings();
    const list = (settings.excludedSites || []).filter((p) => !hostMatches(host, p));
    if (!e.target.checked) list.push(normalizeHost(host));
    settings = await patchSettings({ excludedSites: list });
    paint();
  });
  $('site-notr').addEventListener('change', async (e) => {
    if (!host) { e.target.checked = false; return; }
    settings = await getSettings();
    const hostKey = normalizeHost(host);
    let allow = [...(settings.translateAllowlist || [])];
    let deny = (settings.translateDisallowlist || []).filter((p) => !hostMatches(host, p));
    if (e.target.checked) deny.push(hostKey);
    else if (settings.translateMode === 'allowlist' && !listHasHost(allow, host)) allow.push(hostKey);
    settings = await patchSettings({ translateDisallowlist: deny, translateAllowlist: allow });
    paint();
  });
  $('open-options').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });
  $('dform').addEventListener('submit', (e) => { e.preventDefault(); const q = $('q').value.trim(); if (q) lookup(q); });
  chrome.runtime.sendMessage({ type: 'ensureEngine' }, () => void chrome.runtime.lastError);
  setInterval(refreshStatus, 1500);
}
init();
