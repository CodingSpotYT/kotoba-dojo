// Service worker: keeps the offscreen document (which hosts the analysis Web Worker) alive and handles the toggle command.
import { getSettings, patchSettings } from '../shared/settings.js';

let creating = null;
async function ensureOffscreen() {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (ctx.length) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['WORKERS'],
      justification: 'Runs the Japanese morphological analyzer in a Web Worker so pages are never blocked.',
    }).catch((e) => { if (!/single offscreen/i.test(String(e))) throw e; }).finally(() => { creating = null; });
  }
  await creating;
}

chrome.runtime.onInstalled.addListener(() => ensureOffscreen());
chrome.runtime.onStartup.addListener(() => ensureOffscreen());

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'ensureEngine') {
    ensureOffscreen().then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  return undefined; // engine requests are answered by the offscreen document
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd === 'toggle-furigana') {
    const s = await getSettings();
    await patchSettings({ furigana: !s.furigana });
  }
});
