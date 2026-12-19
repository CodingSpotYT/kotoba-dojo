// Two-level cache for processed text: in-memory Map + IndexedDB (persists across restarts).
// Keys include ENGINE_VERSION so a change to the furigana logic invalidates old entries.
export const ENGINE_VERSION = 'v4';
const DB_NAME = 'furigana-cache';
const STORE = 'text';
const MAX_ENTRIES = 30000;
const MEM_MAX = 4000;

const mem = new Map();
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const s = req.result.createObjectStore(STORE, { keyPath: 'k' });
        s.createIndex('t', 't');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}
const key = (t) => ENGINE_VERSION + '|' + t;

function memSet(k, v) {
  if (mem.size >= MEM_MAX) mem.delete(mem.keys().next().value);
  mem.set(k, v);
}

export async function cacheGetMany(texts) {
  const out = new Array(texts.length).fill(undefined);
  const missing = [];
  texts.forEach((t, i) => {
    const hit = mem.get(key(t));
    if (hit !== undefined) out[i] = hit; else missing.push(i);
  });
  if (!missing.length) return out;
  const db = await openDb();
  if (!db) return out;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    missing.forEach((i) => {
      const r = store.get(key(texts[i]));
      r.onsuccess = () => { if (r.result) { out[i] = r.result.v; memSet(key(texts[i]), r.result.v); } };
    });
    tx.oncomplete = resolve; tx.onerror = resolve; tx.onabort = resolve;
  });
  return out;
}

export async function cachePutMany(entries) {
  for (const [t, v] of entries) memSet(key(t), v);
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const now = Date.now();
    for (const [t, v] of entries) store.put({ k: key(t), v, t: now });
    tx.oncomplete = resolve; tx.onerror = resolve; tx.onabort = resolve;
  });
  if (Math.random() < 0.05) trim(db);
}

function trim(db) {
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const c = store.count();
  c.onsuccess = () => {
    let excess = c.result - MAX_ENTRIES;
    if (excess <= 0) return;
    excess += 2000; // delete in a batch so trimming is rare
    const cur = store.index('t').openCursor();
    cur.onsuccess = () => {
      const cursor = cur.result;
      if (cursor && excess-- > 0) { cursor.delete(); cursor.continue(); }
    };
  };
}

export async function cacheClear() {
  mem.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = resolve; tx.onerror = resolve;
  });
}

export async function cacheCount() {
  const db = await openDb();
  if (!db) return mem.size;
  return new Promise((resolve) => {
    const r = db.transaction(STORE).objectStore(STORE).count();
    r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(mem.size);
  });
}
