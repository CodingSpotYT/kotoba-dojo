// Bridges runtime messages from content scripts / popup to the analysis Web Worker.
// Translation stays on this document because Chrome's Translator API is not available in workers.
import { translateTexts, translatorStatus, prepareTranslator } from './translator.js';

const worker = new Worker('engine.js');
let seq = 0;
const pending = new Map();

worker.onmessage = (e) => {
  const cb = pending.get(e.data.id);
  if (cb) { pending.delete(e.data.id); cb(e.data); }
};
worker.onerror = (e) => console.error('[furigana worker]', e.message);

function call(payload) {
  return new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    worker.postMessage({ id, ...payload });
  });
}

call({ op: 'init', kuromojiPath: chrome.runtime.getURL('kuromoji-dict/'), dictPath: chrome.runtime.getURL('dict/') });

const localOps = {
  translate: ({ texts, dir }) => translateTexts(texts || [], dir || 'en-ja'),
  translatorStatus: () => translatorStatus(),
  prepareTranslator: () => prepareTranslator(),
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return undefined;
  const payload = msg.payload || {};
  if (localOps[payload.op]) {
    localOps[payload.op](payload).then((result) => sendResponse({ result }), (e) => sendResponse({ error: String(e && e.message || e) }));
    return true;
  }
  call(payload).then((r) => sendResponse(r.error ? { error: r.error } : { result: r.result }));
  return true;
});
