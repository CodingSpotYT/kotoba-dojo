// Content script entry point.
import { getSettings, onSettingsChanged, siteActive, siteTranslateAllowed } from '../shared/settings.js';
import { Controller } from './controller.js';
import { YouTubeCaptions, onYouTube } from './youtube.js';
import { DictionaryUI } from './dictionary-ui.js';
import { applyStyleVars, clearStyleVars } from './style.js';
import { engine } from './engine-client.js';
import { PageTranslator } from './translate.js';
import { translator } from './translate-client.js';

(async function init() {
  let settings = await getSettings();
  const host = location.hostname;
  const yt = onYouTube();
  const controller = new Controller(() => settings, { skipYouTubeCaptions: yt });
  const captions = yt ? new YouTubeCaptions(() => settings, controller) : null;
  const dict = new DictionaryUI(() => settings);
  const pageTranslator = new PageTranslator(() => settings, { skipYouTubeCaptions: yt });
  let active = false;
  let engineRequested = false;

  function wantFurigana() { return siteActive(settings, host) && settings.furigana; }
  function wantTranslate() { return siteTranslateAllowed(settings, host); }

  function ensureEngine() {
    if (engineRequested) return;
    engineRequested = true;
    try { chrome.runtime.sendMessage({ type: 'ensureEngine' }, () => void chrome.runtime.lastError); } catch {}
  }

  function onReveal(e) {
    if (settings.replaceReveal !== 'alt' || e.key !== 'Alt') return;
    document.documentElement.classList.toggle('fgn-reveal', e.type === 'keydown');
  }

  let prevKey = '';
  function apply(prev) {
    const on = siteActive(settings, host);
    const furi = wantFurigana();
    if (on) applyStyleVars(settings); else clearStyleVars();

    // Anything that requires a clean restart of scanning.
    const tr = wantTranslate();
    const restartKey = JSON.stringify([furi, tr, settings.visibleOnly, settings.dynamic, settings.batchSize, settings.cacheEnabled]);
    if (tr) {
      ensureEngine();
      if (!pageTranslator.running) pageTranslator.start();
    } else if (pageTranslator.running) pageTranslator.stop();

    if (furi) {
      ensureEngine();
      if (restartKey !== prevKey) { controller.stop(); controller.start(); }
      else if (prev && (prev.displayMode !== settings.displayMode || prev.ytMode !== settings.ytMode)) { controller.rerender(); captions && captions.rerender(); }
    } else { controller.stop(); }
    prevKey = restartKey;

    if (captions) {
      if ((furi || tr) && settings.ytEnabled) {
        if (!captions.poll) captions.start();
        else if (prev && (prev.ytPrefetch !== settings.ytPrefetch || prev.translateEnabled !== settings.translateEnabled)) { captions.videoId = null; }
      } else captions.stop();
    }

    if (on && settings.dictEnabled) { ensureEngine(); dict.start(); } else dict.stop();
    document.removeEventListener('keydown', onReveal, true);
    document.removeEventListener('keyup', onReveal, true);
    if (on && settings.furigana) {
      document.addEventListener('keydown', onReveal, true);
      document.addEventListener('keyup', onReveal, true);
    }
    active = on;
  }

  apply(null);
  onSettingsChanged((next) => {
    const prev = settings;
    settings = next;
    apply(prev);
  });

  // Dark-site detection can change after load (late stylesheets, theme toggles).
  window.addEventListener('load', () => active && applyStyleVars(settings));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => active && applyStyleVars(settings));

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'getStatus') {
      Promise.all([engine.stats().catch(() => null), translator.status().catch(() => null)]).then(([eng, tr]) => sendResponse({
        host, active: siteActive(settings, host), furigana: wantFurigana(), translating: wantTranslate(),
        page: controller.status(), youtube: captions ? captions.status() : null, engine: eng,
        translate: pageTranslator.status(), translator: tr,
      }));
      return true;
    }
    if (msg && msg.type === 'clearCache') { engine.clearCache().finally(() => sendResponse(true)); return true; }
    return undefined;
  });
})();
