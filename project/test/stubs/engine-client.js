// In-process engine for DOM tests (same analysis code the worker uses).
import fs from 'fs';
import { initAnalyzer, analyze } from '../../src/engine/analyzer.js';
import { setDictionaryLoader } from '../../src/engine/dictionary.js';
import { lookupAt, lookupText, lookupToken } from '../../src/engine/lookup.js';
import { breakdownText } from '../../src/engine/breakdown.js';
import { hasKanji } from '../../src/shared/kana.js';
const ROOT = process.cwd();
initAnalyzer(ROOT + '/node_modules/kuromoji/dict/');
setDictionaryLoader(async (n) => JSON.parse(fs.readFileSync(ROOT + '/dict/' + n)));
const mem = new Map();
export const calls = { process: 0, texts: [] };
export const engine = {
  peek: (t) => mem.get(t),
  async process(texts) {
    calls.process++; calls.texts.push(...texts);
    const out = [];
    for (const t of texts) { if (!mem.has(t)) mem.set(t, hasKanji(t) ? await analyze(t) : [t]); out.push(mem.get(t)); }
    return out;
  },
  lookupAt, lookupText, lookupToken, breakdown: breakdownText,
  stats: async () => ({ state: 'ready' }), clearCache: async () => {}, clearMemory: () => mem.clear(),
};
