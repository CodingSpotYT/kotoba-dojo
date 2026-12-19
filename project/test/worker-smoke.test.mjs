// Runs the REAL bundled engine worker (dist/engine.js) in Node with browser-API shims,
// exercising the browser Kuromoji loader (XHR + gunzip), dictionary fetches and the protocol.
import fs from 'fs';
import vm from 'vm';
import assert from 'assert';

const root = new URL('../dist/', import.meta.url).pathname;
const BASE = 'chrome-extension://test/';
class XHR {
  open(m, url) { this.url = url; }
  set responseType(v) {} get responseType() { return 'arraybuffer'; }
  send() {
    const file = root + this.url.replace(BASE, '');
    setTimeout(() => {
      try { const b = fs.readFileSync(file); this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); this.status = 200; this.onload && this.onload({ target: this }); }
      catch (e) { this.status = 404; this.onerror && this.onerror(e); }
    }, 0);
  }
}
const messages = [];
const waiters = new Map();
const sandbox = {
  console, setTimeout, clearTimeout, setInterval, Promise, URL, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer, Int32Array, Uint16Array, Uint32Array, Float32Array, Int8Array, DataView, Math, JSON, Date,
  XMLHttpRequest: XHR,
  fetch: async (url) => { const b = fs.readFileSync(root + url.replace(BASE, '')); return { ok: true, json: async () => JSON.parse(b) }; },
  indexedDB: undefined,
  postMessage: (m) => { const w = waiters.get(m.id); if (w) { waiters.delete(m.id); w(m); } },
};
sandbox.self = sandbox; sandbox.window = undefined;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(root + 'engine.js', 'utf8'), sandbox);
let n = 0;
const call = (payload) => new Promise((resolve) => { const id = ++n; waiters.set(id, resolve); sandbox.onmessage({ data: { id, ...payload } }); });

await call({ op: 'init', kuromojiPath: BASE + 'kuromoji-dict/', dictPath: BASE + 'dict/' });
const t0 = Date.now();
const r = await call({ op: 'process', texts: ['今日は学校に行きます。', 'ひらがな'], cache: false });
assert.ok(!r.error, r.error);
const first = r.result[0];
const text = first.map((i) => typeof i === 'string' ? i : i.sp ? '' : i.p.map((p) => typeof p === 'string' ? p : `${p[0]}(${p[1]})`).join('')).join('');
console.log('worker bundle ->', text, `(engine ready in ${Date.now() - t0} ms)`);
assert.equal(text, '今日(きょう)は学校(がっこう)に行(い)きます。');
assert.deepEqual(r.result[1], ['ひらがな']);
const l = await call({ op: 'lookupText', text: '学校' });
assert.ok(l.result.entries[0].senses[0].gloss.includes('school'));
const st = await call({ op: 'stats' });
console.log('stats', JSON.stringify(st.result));
assert.equal(st.result.state, 'ready');
console.log('worker smoke test passed');
process.exit(0);
