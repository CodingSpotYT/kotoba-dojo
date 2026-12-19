import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import assert from 'assert';
import path from 'path';

const stub = path.resolve('test/stubs/engine-client.js');
const trStub = path.resolve('test/stubs/translate-client.js');
await build({
  entryPoints: ['test/harness.js'], outfile: 'test/.harness.mjs', bundle: true, format: 'esm', platform: 'node', loader: { '.css': 'text' }, logLevel: 'error',
  external: ['jsdom', 'kuromoji', 'fs'],
  plugins: [{ name: 'stub-engine', setup(b) {
    b.onResolve({ filter: /engine-client\.js$/ }, () => ({ path: stub }));
    b.onResolve({ filter: /translate-client\.js$/ }, () => ({ path: trStub }));
  } }],
});

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://www.youtube.com/watch?v=abc123', pretendToBeVisual: true });
const w = dom.window;
for (const k of ['window', 'document', 'Node', 'Element', 'MutationObserver', 'CustomEvent', 'Event', 'MouseEvent', 'KeyboardEvent', 'location', 'getComputedStyle', 'HTMLElement']) {
  Object.defineProperty(globalThis, k, { value: w[k] ?? w, configurable: true, writable: true });
}
globalThis.window = w; globalThis.document = w.document;
w.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.matchMedia = w.matchMedia;
globalThis.innerWidth = 1200; globalThis.innerHeight = 800;
globalThis.performance = w.performance ?? performance;

const H = await import('./.harness.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srcText = (el) => { const c = el.cloneNode(true); c.querySelectorAll('rt,rp').forEach((n) => n.remove()); return c.textContent; };
const rts = (el) => [...el.querySelectorAll('rt')].map((n) => n.textContent);
let settings = { ...H.DEFAULTS, visibleOnly: false, debounceMs: 20 };
let passed = 0;
const ok = (name, fn) => { try { fn(); passed++; console.log('PASS', name); } catch (e) { console.error('FAIL', name, '\n', e.message); process.exitCode = 1; } };

// ------------------------------------------------------------------ page controller
document.body.innerHTML = `
  <p id="a">今日は学校に行きます。</p>
  <p id="kana">ひらがなとカタカナだけ</p>
  <textarea id="ta">日本語の入力</textarea>
  <input id="inp" value="日本語">
  <pre id="pre">日本語のコード</pre><code id="code">漢字</code>
  <div id="edit" contenteditable="true">編集中の文章</div>
  <p id="rb"><ruby>既存<rt>きそん</rt></ruby>のルビ</p>
  <p id="mix">Hello 世界 and English、日本語です。</p>
  <button id="btn">送信する</button>`;
await H.engine.process(['日本']); // wait for the tokenizer dictionary to load
const ctl = new H.Controller(() => settings);
ctl.start();
await sleep(400);
ok('basic sentence rendered with ruby', () => {
  const a = document.getElementById('a');
  assert.equal(srcText(a), '今日は学校に行きます。');
  assert.deepEqual(rts(a), ['きょう', 'がっこう', 'い']);
  assert.equal(a.querySelectorAll('ruby').length, 3);
});
ok('kana-only text untouched', () => assert.equal(document.getElementById('kana').children.length, 0));
ok('textarea / input / pre / code / contenteditable / existing ruby untouched', () => {
  for (const id of ['ta', 'pre', 'code', 'edit']) assert.equal(document.getElementById(id).querySelector('ruby'), null, id);
  assert.equal(document.getElementById('rb').querySelectorAll('rt').length, 1);
  assert.equal(document.getElementById('rb').querySelector('rt').textContent, 'きそん');
});
ok('mixed Japanese/English keeps text & spacing', () => {
  const m = document.getElementById('mix');
  assert.equal(srcText(m), 'Hello 世界 and English、日本語です。');
  assert.deepEqual(rts(m), ['せかい', 'にほんご']);
});
ok('buttons are processed', () => assert.deepEqual(rts(document.getElementById('btn')), ['そうしん']));

// dynamic content
const dyn = document.createElement('div'); dyn.innerHTML = '<ul><li>天気予報</li><li>最新ニュース</li></ul>';
document.body.append(dyn);
await sleep(300);
ok('dynamically added content is processed', () => assert.deepEqual(rts(dyn), ['てんき', 'よほう', 'さいしん']));

// site rewrites a text node (React-style nodeValue update)
const tn = document.getElementById('a').firstChild.parentElement; // wrapper owner check below
const p2 = document.createElement('p'); p2.textContent = '昨日は雨でした'; document.body.append(p2);
await sleep(250);
const node = p2.firstChild;
ok('framework-held text node stays in DOM (emptied) and keeps working', () => { assert.equal(node.parentNode, p2); assert.equal(node.nodeValue, ''); assert.ok(p2.querySelector('ruby')); });
node.nodeValue = '明日は晴れ';
await sleep(300);
ok('site text update is re-rendered', () => { assert.equal(srcText(p2), '明日は晴れ'); assert.deepEqual(rts(p2), ['あした', 'は']); });
p2.removeChild(node); await sleep(100);
ok('removing the text node removes its wrapper', () => assert.equal(p2.querySelector('.fgn-wrap'), null));

// display modes
settings = { ...settings, displayMode: 'replace' }; ctl.rerender();
ok('replacement mode swaps kanji for hiragana', () => {
  const a = document.getElementById('a');
  assert.equal(a.querySelectorAll('ruby').length, 0);
  assert.deepEqual([...a.querySelectorAll('.fgn-rep-r')].map((n) => n.textContent), ['きょう', 'がっこう', 'いき']);
  assert.deepEqual([...a.querySelectorAll('.fgn-rep-o')].map((n) => n.textContent), ['今日', '学校', '行き']);
  const vis = a.cloneNode(true); vis.querySelectorAll('.fgn-rep-o').forEach((n) => n.remove());
  assert.equal(vis.textContent.replace(/\s+/g, ' ').trim(), 'きょうは がっこうに いきます。');
});
settings = { ...settings, displayMode: 'ruby' }; ctl.rerender();
ok('switching back to ruby restores ruby', () => assert.equal(document.getElementById('a').querySelectorAll('ruby').length, 3));

// ------------------------------------------------------------------ dictionary
const dict = new H.DictionaryUI(() => settings);
dict.start();
document.querySelector('#a .fgn-tok').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 50 }));
await sleep(300);
ok('click on word opens dictionary panel with reading and definition', () => {
  const host = document.getElementById('fgn-dict-host');
  assert.ok(host, 'host');
  const txt = host.shadowRoot.querySelector('.panel').textContent;
  assert.match(txt, /今日/); assert.match(txt, /today|this day/i);
});
ok('Escape closes panel', () => { document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(document.getElementById('fgn-dict-host').shadowRoot.querySelector('.panel'), null); });
ok('shortcut matching', () => { assert.ok(H.comboMatches('Alt+J', { key: 'j', code: 'KeyJ', altKey: true })); assert.ok(!H.comboMatches('Alt+J', { key: 'j', code: 'KeyJ' })); });
await dict.show({ kind: 'text', text: '今日は学校に行きます。' }, { x: 40, y: 40 }, false);
await sleep(300);
ok('selecting a sentence opens a full breakdown with translation, structure and particles', () => {
  const txt = document.getElementById('fgn-dict-host').shadowRoot.querySelector('.panel').textContent;
  assert.match(txt, /今日は学校に行きます/);
  assert.match(txt, /I go to school today/);
  assert.match(txt, /topic/);
  assert.match(txt, /school/i);
  assert.match(txt, /Structure/);
});
dict.stop();

// ------------------------------------------------------------------ stop restores the page
ctl.stop();
ok('stop() restores original DOM text', () => {
  const a = document.getElementById('a');
  assert.equal(a.querySelector('.fgn-wrap'), null);
  assert.equal(a.textContent, '今日は学校に行きます。');
});

// ------------------------------------------------------------------ YouTube
document.body.innerHTML = `<div id="movie_player"><div class="ytp-caption-window-container"><div class="caption-window"><div class="captions-text"><span class="caption-visual-line"><span class="ytp-caption-segment">今日は天気がいいですね</span></span></div></div></div></div>`;
const ytCtl = new H.Controller(() => settings, { skipYouTubeCaptions: true });
const yt = new H.YouTubeCaptions(() => settings, ytCtl);
ytCtl.start();
yt.start();
await sleep(150);
const seg = () => document.querySelector('.ytp-caption-segment');
ok('YouTube caption is rendered in place (no duplicate layer)', () => {
  assert.equal(srcText(seg()), '今日は天気がいいですね');
  assert.deepEqual(rts(seg()), ['きょう', 'てんき']);
  assert.equal(document.querySelectorAll('.ytp-caption-segment').length, 1);
});
ok('generic scanner leaves caption container to the YouTube module (no double render)', () => assert.equal(seg().querySelectorAll('ruby').length, 2));
// YouTube replaces text the way it does natively
seg().textContent = '明日は雨が降るでしょう';
await sleep(120);
ok('caption text change (textContent replace) is re-rendered', () => assert.deepEqual(rts(seg()).slice(0, 2), ['あした', 'あめ']));
// pre-processed strings render synchronously (before next paint)
await H.engine.process(['私は日本語を勉強します']);
seg().textContent = '私は日本語を勉強します';
await Promise.resolve(); await Promise.resolve();
ok('pre-cached caption renders synchronously in the mutation microtask', () => assert.ok(seg().querySelector('ruby'), 'no ruby yet'));
// identical text is not re-tokenized
const before = H.calls.texts.length;
seg().textContent = '私は日本語を勉強します'; await sleep(60);
ok('identical caption text is not processed again', () => assert.equal(H.calls.texts.length, before));
ok('json3 track parsing extracts caption strings', () => {
  const texts = H.parseJson3({ events: [{ tStartMs: 0, segs: [{ utf8: '今日は' }, { utf8: '天気が' }] }, { tStartMs: 1000, segs: [{ utf8: 'いい\n天気ですね' }] }, { tStartMs: 2000 }, { tStartMs: 3000, segs: [{ utf8: 'ok' }] }] });
  assert.ok(texts.includes('今日は天気が')); assert.ok(texts.includes('天気ですね'));
  assert.ok(!texts.includes('ok'));
});
yt.stop(); ytCtl.stop();
ok('YouTube stop() restores caption text', () => assert.equal(document.querySelector('.ytp-caption-segment').textContent, '私は日本語を勉強します'));

console.log(process.exitCode ? 'DOM tests FAILED' : `all ${passed} DOM tests passed`);
process.exit(process.exitCode || 0);
