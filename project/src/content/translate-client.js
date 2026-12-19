// Content-side client for the offscreen translator. Caches completed translations and
// de-duplicates in-flight strings so identical webpage text is never translated twice.
const MEM_MAX = 6000;
const memory = new Map();
const inflight = new Map();

function send(payload) {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage({ target: 'offscreen', payload }, (res) => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(err.message));
        if (!res) return reject(new Error('no response'));
        if (res.error) return reject(new Error(res.error));
        resolve(res.result);
      });
    } catch (e) { reject(e); }
  });
}

async function call(payload, attempt = 0) {
  try { return await send(payload); }
  catch (e) {
    if (attempt >= 6 || /context invalidated/i.test(e.message)) throw e;
    try { await new Promise((r) => chrome.runtime.sendMessage({ type: 'ensureEngine' }, () => { void chrome.runtime.lastError; r(); })); } catch {}
    await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    return call(payload, attempt + 1);
  }
}

function remember(text, ja) {
  if (memory.size >= MEM_MAX) memory.delete(memory.keys().next().value);
  memory.set(text, ja);
}

export const translator = {
  peek: (text, dir = 'en-ja') => memory.get(dir + '|' + text),
  translateToEnglish: (texts) => translator.translate(texts, 'ja-en'),
  async translate(texts, dir = 'en-ja') {
    const need = [];
    const waits = [];
    const result = new Array(texts.length);
    const keyOf = (t) => dir + '|' + t;
    texts.forEach((t, i) => {
      const hit = memory.get(keyOf(t));
      if (hit) { result[i] = hit; return; }
      if (inflight.has(keyOf(t))) { waits.push(inflight.get(keyOf(t)).then((v) => { result[i] = v; })); return; }
      if (!need.includes(t)) need.push(t);
    });
    if (need.length) {
      const p = call({ op: 'translate', texts: need, dir });
      need.forEach((t, k) => {
        inflight.set(keyOf(t), p.then((arr) => arr[k]));
        inflight.get(keyOf(t)).then((v) => { remember(keyOf(t), v); inflight.delete(keyOf(t)); }, () => inflight.delete(keyOf(t)));
      });
      const arr = await p;
      need.forEach((t, k) => remember(keyOf(t), arr[k]));
      texts.forEach((t, i) => { if (result[i] === undefined) result[i] = arr[need.indexOf(t)]; });
    }
    await Promise.all(waits);
    return result;
  },
  status: () => call({ op: 'translatorStatus' }),
  prepare: () => call({ op: 'prepareTranslator' }),
  clearMemory: () => memory.clear(),
};
