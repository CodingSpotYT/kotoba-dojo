import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import assert from 'assert';
import path from 'path';
import fs from 'fs';

const engineStub = path.resolve('test/stubs/engine-client.js');
const translatorStub = path.resolve('test/.translate-stub.js');
fs.writeFileSync(translatorStub, `
const dict = {
  'Please click the button below to continue.': '続行するには下のボタンをクリックしてください。',
  'The weather is nice today.': '今日は天気がいいです。',
  'Comments': 'コメント',
};
function translateMarked(src) {
  return src.replace(/⟦(\\d+)⟧([\\s\\S]*?)⟦\\/\\1⟧/g, (_, i, text) => '⟦' + i + '⟧' + (dict[text.trim()] || ('訳:' + text.trim())) + '⟦/' + i + '⟧');
}
export const translator = {
  peek: () => undefined,
  async translate(texts) { return texts.map(translateMarked); },
  async translateToEnglish(texts) { return texts.map((t) => 'EN:' + t); },
  status: async () => ({ engine: 'stub', ready: true }),
  prepare: async () => ({ engine: 'stub', ready: true }),
  clearMemory() {},
};
`);

await build({
  entryPoints: ['src/content/translate.js'], outfile: 'test/.translate.mjs', bundle: true, format: 'esm', platform: 'node', loader: { '.css': 'text' }, logLevel: 'error',
  plugins: [{ name: 'stub-tr', setup(b) { b.onResolve({ filter: /translate-client\.js$/ }, () => ({ path: translatorStub })); } }],
});
await build({
  entryPoints: ['test/harness.js'], outfile: 'test/.harness.mjs', bundle: true, format: 'esm', platform: 'node', loader: { '.css': 'text' }, logLevel: 'error',
  external: ['jsdom', 'kuromoji', 'fs'],
  plugins: [{ name: 'stub-engine', setup(b) {
    b.onResolve({ filter: /engine-client\.js$/ }, () => ({ path: engineStub }));
    b.onResolve({ filter: /translate-client\.js$/ }, () => ({ path: translatorStub }));
  } }],
});

const dom = new JSDOM('<!doctype html><html lang="en"><body></body></html>', { url: 'https://example.com/news', pretendToBeVisual: true });
const w = dom.window;
for (const k of ['window', 'document', 'Node', 'Element', 'MutationObserver', 'CustomEvent', 'Event', 'location', 'getComputedStyle', 'HTMLElement']) {
  Object.defineProperty(globalThis, k, { value: w[k] ?? w, configurable: true, writable: true });
}
globalThis.window = w; globalThis.document = w.document;
w.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.matchMedia = w.matchMedia;

const T = await import('./.translate.mjs');
const H = await import('./.harness.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (name, fn) => { try { fn(); passed++; console.log('PASS', name); } catch (e) { console.error('FAIL', name, '\n', e.message); process.exitCode = 1; } };

document.body.innerHTML = `
  <p id="a">Please click the button below to continue.</p>
  <p id="b">The weather is nice today.</p>
  <p id="ja">今日は学校に行きます。</p>
  <pre id="pre">Please do not translate code.</pre>
  <input id="inp" value="Search">
  <p id="url">https://example.com/path</p>
  <div id="author-text">Some Channel Name</div>
  <button id="c">Comments</button>
`;

let settings = { ...H.DEFAULTS, visibleOnly: false, debounceMs: 20, translateEnabled: true, furigana: true };
const tr = new T.PageTranslator(() => settings);
tr.start();
await sleep(250);
ok('English paragraph is translated into Japanese', () => {
  assert.match(document.getElementById('a').textContent, /続行するには/);
  assert.match(document.getElementById('b').textContent, /今日は天気|天気がいい/);
});
ok('existing Japanese, code, inputs, URLs and usernames are left alone', () => {
  assert.equal(document.getElementById('ja').textContent, '今日は学校に行きます。');
  assert.equal(document.getElementById('pre').textContent, 'Please do not translate code.');
  assert.equal(document.getElementById('url').textContent, 'https://example.com/path');
  assert.equal(document.getElementById('author-text').textContent, 'Some Channel Name');
});
ok('common UI labels use the glossary', () => assert.equal(document.getElementById('c').textContent, 'コメント'));

const ctl = new H.Controller(() => settings);
ctl.start();
await sleep(350);
ok('furigana is applied to translated Japanese', () => {
  const b = document.getElementById('b');
  assert.ok(b.querySelector('ruby'), 'expected ruby on translated text');
  assert.match(b.textContent, /今日|天気/);
});

const dyn = document.createElement('p'); dyn.id = 'dyn'; dyn.textContent = 'The weather is nice today.';
document.body.append(dyn);
await sleep(300);
ok('dynamically added English is translated', () => {
  const dynEl = document.getElementById('dyn');
  const c = dynEl.cloneNode(true); c.querySelectorAll('rt,rp').forEach((n) => n.remove());
  assert.match(c.textContent, /今日は天気/);
});

settings = { ...settings, displayMode: 'replace' }; ctl.rerender();
ok('replacement mode still works after translation', () => {
  const b = document.getElementById('b');
  assert.ok(b.querySelector('.fgn-rep-r'));
});

tr.stop(); ctl.stop();
ok('stopping translation restores original English', () => {
  assert.equal(document.getElementById('a').textContent, 'Please click the button below to continue.');
  assert.equal(document.getElementById('b').textContent, 'The weather is nice today.');
});

console.log(process.exitCode ? 'translation tests FAILED' : `all ${passed} translation tests passed`);
process.exit(process.exitCode || 0);
