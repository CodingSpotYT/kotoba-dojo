// English -> Japanese translator hosted in the offscreen document.
// Primary engine: Chrome's built-in Translator API (on-device, Chrome 138+).
// Fallback: Google Translate's public webpage endpoint, used only when the built-in API
// is missing or cannot start. The fallback is free and unofficial; page text is sent to Google.
const PAIRS = {
  'en-ja': { sourceLanguage: 'en', targetLanguage: 'ja' },
  'ja-en': { sourceLanguage: 'ja', targetLanguage: 'en' },
};
const MEM_MAX = 8000;
const memory = new Map();
const translators = { 'en-ja': null, 'ja-en': null };
const creating = { 'en-ja': null, 'ja-en': null };
let engine = 'idle'; // idle | builtin | google | unavailable
let lastError = null;
let builtinAvailability = 'unknown';

function remember(src, dst) {
  if (memory.size >= MEM_MAX) memory.delete(memory.keys().next().value);
  memory.set(src, dst);
}

async function builtinAvailable(dir = 'en-ja') {
  if (!('Translator' in self)) { builtinAvailability = 'unavailable'; return 'unavailable'; }
  try {
    const availability = await Translator.availability(PAIRS[dir] || PAIRS['en-ja']);
    if (dir === 'en-ja') builtinAvailability = availability;
    return availability;
  } catch {
    if (dir === 'en-ja') builtinAvailability = 'unavailable';
    return 'unavailable';
  }
}

async function getBuiltin(dir = 'en-ja') {
  if (translators[dir]) return translators[dir];
  if (creating[dir]) return creating[dir];
  creating[dir] = (async () => {
    const availability = await builtinAvailable(dir);
    if (availability === 'unavailable') throw new Error('builtin translator unavailable');
    translators[dir] = await Translator.create(PAIRS[dir]);
    engine = 'builtin';
    lastError = null;
    return translators[dir];
  })().finally(() => { creating[dir] = null; });
  return creating[dir];
}

async function translateBuiltin(texts, dir) {
  const t = await getBuiltin(dir);
  const out = [];
  for (const text of texts) out.push(await t.translate(text));
  return out;
}

function googleUrl(dir) {
  const pair = PAIRS[dir] || PAIRS['en-ja'];
  return `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${pair.sourceLanguage}&tl=${pair.targetLanguage}&dt=t`;
}

async function translateGoogleBatch(texts, dir) {
  const body = new URLSearchParams({ q: texts.join('\n') });
  const res = await fetch(googleUrl(dir), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body });
  if (!res.ok) throw new Error('google translate http ' + res.status);
  const data = await res.json();
  const joined = (data[0] || []).map((seg) => (seg && seg[0]) || '').join('');
  const lines = joined.split('\n');
  if (lines.length !== texts.length) {
    const out = [];
    for (const text of texts) out.push(await translateGoogleOne(text, dir));
    return out;
  }
  engine = 'google';
  return lines;
}

async function translateGoogleOne(text, dir) {
  const body = new URLSearchParams({ q: text });
  const res = await fetch(googleUrl(dir), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body });
  if (!res.ok) throw new Error('google translate http ' + res.status);
  const data = await res.json();
  engine = 'google';
  return (data[0] || []).map((seg) => (seg && seg[0]) || '').join('');
}

async function translateMissing(texts, dir) {
  try {
    return await translateBuiltin(texts, dir);
  } catch (e) {
    lastError = String(e && e.message || e);
    translators[dir] = null;
    try { return await translateGoogleBatch(texts, dir); }
    catch (e2) {
      lastError = String(e2 && e2.message || e2);
      engine = 'unavailable';
      throw e2;
    }
  }
}

export async function translatorStatus() {
  await builtinAvailable();
  return { engine, availability: builtinAvailability, error: lastError, cached: memory.size, ready: !!translators['en-ja'] || engine === 'google' };
}

export async function prepareTranslator() {
  try { await getBuiltin('en-ja'); }
  catch (e) {
    lastError = String(e && e.message || e);
    try { await translateGoogleOne('Hello', 'en-ja'); }
    catch (e2) { lastError = String(e2 && e2.message || e2); engine = 'unavailable'; }
  }
  try { await getBuiltin('ja-en'); } catch {}
  return translatorStatus();
}

export async function translateTexts(texts, dir = 'en-ja') {
  const out = new Array(texts.length);
  const missing = [];
  const index = [];
  const keyOf = (t) => dir + '|' + t;
  texts.forEach((t, i) => {
    const hit = memory.get(keyOf(t));
    if (hit !== undefined) out[i] = hit;
    else { missing.push(t); index.push(i); }
  });
  if (missing.length) {
    const unique = [...new Set(missing)];
    const fresh = await translateMissing(unique, dir);
    const map = new Map(unique.map((t, i) => [t, fresh[i]]));
    missing.forEach((t, k) => {
      const translated = map.get(t);
      remember(keyOf(t), translated);
      out[index[k]] = translated;
    });
  }
  return out;
}
