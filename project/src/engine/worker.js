// Web Worker entry: owns Kuromoji, the dictionary and the IndexedDB cache.
import { initAnalyzer, analyze, analyzerStatus } from './analyzer.js';
import { cacheGetMany, cachePutMany, cacheClear, cacheCount } from './cache.js';
import { setDictionaryLoader } from './dictionary.js';
import { lookupAt, lookupText, lookupToken } from './lookup.js';
import { breakdownText } from './breakdown.js';
import { hasKanji } from '../shared/kana.js';

const stats = { processed: 0, cacheHits: 0, analyzed: 0 };

async function processTexts(texts, useCache) {
  const out = new Array(texts.length);
  const unique = [...new Set(texts)];
  const resolved = new Map();
  if (useCache) {
    const hits = await cacheGetMany(unique);
    unique.forEach((t, i) => { if (hits[i] !== undefined) { resolved.set(t, hits[i]); stats.cacheHits++; } });
  }
  const todo = unique.filter((t) => !resolved.has(t));
  const fresh = [];
  for (const t of todo) {
    const items = hasKanji(t) ? await analyze(t) : [t];
    resolved.set(t, items);
    fresh.push([t, items]);
    stats.analyzed++;
  }
  if (useCache && fresh.length) cachePutMany(fresh);
  texts.forEach((t, i) => { out[i] = resolved.get(t); });
  stats.processed += texts.length;
  return out;
}

const handlers = {
  async init({ kuromojiPath, dictPath }) {
    setDictionaryLoader(async (name) => (await fetch(dictPath + name)).json());
    initAnalyzer(kuromojiPath).catch(() => {});
    return true;
  },
  async process({ texts, cache }) { return processTexts(texts, cache !== false); },
  lookupAt: ({ text, offset }) => lookupAt(text, offset),
  lookupText: ({ text }) => lookupText(text),
  lookupToken: (m) => lookupToken(m),
  breakdown: ({ text }) => breakdownText(text),
  async stats() { return { ...stats, ...analyzerStatus(), cached: await cacheCount() }; },
  async clearCache() { await cacheClear(); return true; },
};

self.onmessage = async (e) => {
  const { id, op, ...rest } = e.data;
  try {
    const result = await handlers[op](rest);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
