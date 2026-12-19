// Local JMdict lookup. Data files (built from jmdict-simplified, see README) are sharded:
//   i<N>.json  — index: headword -> [entry ids], N = codepoint(first char) % idx
//   e<M>.json  — entries, 'esz' per file
// Entry: [kanjiForms[], kanaForms[], [[pos[], glosses[]], ...], example?]
let loader = null; // async (filename) => parsed JSON
let meta = null;
let posTags = {};
const idxCache = new Map();
const entCache = new Map();
const LRU_MAX = 40;

export function setDictionaryLoader(fn) { loader = fn; meta = null; idxCache.clear(); entCache.clear(); }

async function cached(map, name) {
  if (map.has(name)) { const v = map.get(name); map.delete(name); map.set(name, v); return v; }
  const p = loader(name).catch(() => null);
  map.set(name, p);
  if (map.size > LRU_MAX) map.delete(map.keys().next().value);
  return p;
}

async function ensureMeta() {
  if (meta) return;
  meta = await loader('meta.json');
  try { posTags = (await loader('pos.json')) || {}; } catch { posTags = {}; }
}

export async function lookupExact(term) {
  if (!term || !loader) return [];
  await ensureMeta();
  const idx = await cached(idxCache, `i${term.codePointAt(0) % meta.idx}.json`);
  const ids = idx && idx[term];
  if (!ids) return [];
  const results = [];
  for (const id of ids.slice(0, 8)) {
    const file = await cached(entCache, `e${Math.floor(id / meta.esz)}.json`);
    const e = file && file[id % meta.esz];
    if (!e) continue;
    results.push({
      kanji: e[0], kana: e[1],
      senses: e[2].map(([pos, gloss]) => ({ pos: pos.map((p) => posTags[p] || p), gloss })),
      example: e[3] ? { ja: e[3][0], en: e[3][1] } : null,
    });
  }
  return results;
}

/** Try several candidate strings in order and return the first that hits. */
export async function lookupFirst(candidates) {
  const seen = new Set();
  for (const c of candidates) {
    if (!c || seen.has(c)) continue;
    seen.add(c);
    const r = await lookupExact(c);
    if (r.length) return { term: c, entries: r };
  }
  return { term: null, entries: [] };
}
