// Content-side client for the offscreen engine. Adds an in-memory cache (so repeated or pre-fetched
// strings render synchronously), request de-duplication and connection retries.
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
  try {
    return await send(payload);
  } catch (e) {
    if (attempt >= 6 || /context invalidated/i.test(e.message)) throw e;
    try { await new Promise((r) => chrome.runtime.sendMessage({ type: 'ensureEngine' }, () => { void chrome.runtime.lastError; r(); })); } catch {}
    await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    return call(payload, attempt + 1);
  }
}

function remember(text, items) {
  if (memory.size >= MEM_MAX) memory.delete(memory.keys().next().value);
  memory.set(text, items);
}

export const engine = {
  /** Synchronous cache lookup — returns items or undefined. */
  peek: (text) => memory.get(text),

  /** Resolve items for many strings, batching misses into one worker round-trip. */
  async process(texts, { cache = true } = {}) {
    const need = [];
    const waits = [];
    const result = new Array(texts.length);
    texts.forEach((t, i) => {
      const hit = memory.get(t);
      if (hit) { result[i] = hit; return; }
      if (inflight.has(t)) { waits.push(inflight.get(t).then((v) => { result[i] = v; })); return; }
      if (!need.includes(t)) need.push(t);
    });
    if (need.length) {
      const p = call({ op: 'process', texts: need, cache });
      need.forEach((t, k) => {
        inflight.set(t, p.then((arr) => arr[k]));
        inflight.get(t).then((v) => { remember(t, v); inflight.delete(t); }, () => inflight.delete(t));
      });
      const arr = await p;
      need.forEach((t, k) => { remember(t, arr[k]); });
      texts.forEach((t, i) => { if (result[i] === undefined) result[i] = arr[need.indexOf(t)]; });
    }
    await Promise.all(waits);
    return result;
  },

  lookupAt: (text, offset) => call({ op: 'lookupAt', text, offset }),
  lookupText: (text) => call({ op: 'lookupText', text }),
  lookupToken: (tok) => call({ op: 'lookupToken', ...tok }),
  breakdown: (text) => call({ op: 'breakdown', text }),
  stats: () => call({ op: 'stats' }),
  clearCache: () => { memory.clear(); return call({ op: 'clearCache' }); },
  clearMemory: () => memory.clear(),
};
