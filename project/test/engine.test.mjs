import fs from 'fs';
import assert from 'assert';
import { initAnalyzer, analyze } from '../src/engine/analyzer.js';
import { itemsToParenText, itemsToReplaceText } from '../src/engine/furigana.js';
import { looksEnglish, glossaryLookup } from '../src/shared/translate-util.js';
import { DEFAULTS, siteTranslateAllowed as siteTr } from '../src/shared/settings.js';
import { setDictionaryLoader } from '../src/engine/dictionary.js';
import { lookupAt, lookupText } from '../src/engine/lookup.js';
import { breakdownText } from '../src/engine/breakdown.js';

initAnalyzer(new URL('../node_modules/kuromoji/dict/', import.meta.url).pathname);
setDictionaryLoader(async (n) => JSON.parse(fs.readFileSync(new URL('../dict/' + n, import.meta.url))));

const cases = [
  ['今日は学校に行きます。', '今日(きょう)は学校(がっこう)に行(い)きます。'],
  ['日本語を勉強している', '日本語(にほんご)を勉強(べんきょう)している'],
  ['食べさせられた', '食(た)べさせられた'],
  ['引き出しの中', '引(ひ)き出(だ)しの中(なか)'],
  ['一人で行く', '一人(ひとり)で行(い)く'],
  ['彼は大きな声で言った', '彼(かれ)は大(おお)きな声(こえ)で言(い)った'],
  ['2024年の東京', '2024年(ねん)の東京(とうきょう)'],
  ['ひらがなとカタカナだけ', 'ひらがなとカタカナだけ'],
  ['Hello、世界!', 'Hello、世界(せかい)!'],
  ['人々の暮らし', '人々(ひとびと)の暮(く)らし'],
  ['日本', '日本(にほん)'],
];
let fail = 0;
for (const [input, expected] of cases) {
  const got = itemsToParenText(await analyze(input));
  const ok = got === expected;
  if (!ok) fail++;
  console.log(ok ? 'PASS' : 'FAIL', input, '->', got, ok ? '' : '(expected ' + expected + ')');
}
// token metadata for dictionary clicks
const items = await analyze('学校に行きます');
const tok = items.find((i) => typeof i !== 'string' && i.s === '行き');
assert.equal(tok.b, '行く');

// dictionary
const r1 = await lookupText('学校');
console.log('学校 ->', r1.term, r1.entries[0]?.senses[0].gloss, r1.entries[0]?.example);
assert.ok(r1.entries.length && r1.entries[0].senses[0].gloss.includes('school'));
const text = '昨日、友達と食べさせられた';
const r2 = await lookupAt(text, text.indexOf('食'));
console.log('lookupAt 食べさせられた ->', r2.term, r2.surface, r2.reading, r2.entries[0]?.senses[0].gloss);
assert.ok(r2.entries.length);
const r3 = await lookupText('たべる');
console.log('たべる ->', r3.term, r3.entries[0]?.kanji, r3.entries[0]?.senses[0].pos);
assert.ok(r3.entries.length);
const spaced = [
  ['今日は学校に行きます。', 'きょうは がっこうに いきます。'],
  ['日本語を勉強している', 'にほんごを べんきょうしている'],
  ['彼は大きな声で言った', 'かれは おおきなこえで いった'],
  ['これは面白い本です', 'これは おもしろい ほんです'],
  ['一人で行く', 'ひとりで いく'],
];
for (const [input, expected] of spaced) {
  const items = await analyze(input);
  const ruby = itemsToParenText(items);
  const got = itemsToReplaceText(items);
  const ok = got === expected;
  if (!ok) fail++;
  console.log(ok ? 'PASS' : 'FAIL', 'replace', input, '->', got, ok ? '' : '(expected ' + expected + ')');
  if (input === '今日は学校に行きます。' && ruby !== '今日(きょう)は学校(がっこう)に行(い)きます。') { fail++; console.log('FAIL ruby changed', ruby); }
}
assert.equal(looksEnglish('Please click the button below to continue.'), true);
assert.equal(looksEnglish('今日は学校に行きます。'), false);
assert.equal(looksEnglish('https://example.com'), false);
assert.equal(glossaryLookup('Comments'), 'コメント');
assert.equal(siteTr({ ...DEFAULTS, translateEnabled: true, translateMode: 'all', translateDisallowlist: ['youtube.com'] }, 'www.youtube.com'), false);
assert.equal(siteTr({ ...DEFAULTS, translateEnabled: true, translateMode: 'allowlist', translateAllowlist: ['youtube.com'] }, 'm.youtube.com'), true);
assert.equal(siteTr({ ...DEFAULTS, translateEnabled: true, translateMode: 'allowlist', translateAllowlist: ['example.com'] }, 'youtube.com'), false);
const br = await breakdownText('今日は学校に行きます。');
assert.equal(br.wordLike, false);
assert.ok(br.phrases.length >= 3);
assert.ok(br.tokens.some((t) => t.surface === 'は' && /topic/.test(t.note)));
assert.ok(br.tokens.some((t) => t.surface === 'に' && /target/.test(t.note)));
assert.ok(br.tokens.some((t) => t.surface === '学校' && t.gloss.some((g) => /school/i.test(g))));
assert.equal((await breakdownText('学校')).wordLike, true);
console.log('breakdown ->', br.reading, br.phrases.map((p) => p.text + '/' + p.role).join(' | '));
console.log(fail ? `${fail} furigana case(s) FAILED` : 'all furigana cases passed');
process.exit(fail ? 1 : 0);
