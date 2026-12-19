// Pure furigana generation: turns Kuromoji tokens into renderable items.
// No DOM, no I/O — runs in the worker and in Node tests.
import { hasKanji, kataToHira, escapeRe, KANJI_RUN_SPLIT_RE, HIRAGANA_ONLY_RE } from '../shared/kana.js';
import { bunsetsuBreak } from './spacing.js';

// IPADIC occasionally prefers a dated or literary reading. Applied to whole tokens only.
const TOKEN_OVERRIDES = { 日本: 'ニホン' };

// Irregular (jukujikun-like) readings that the tokenizer splits into wrong per-character readings.
// Applied to adjacent token pairs; value is the katakana reading of the whole word.
const COMPOUND_READINGS = {
  一人: 'ヒトリ', 二人: 'フタリ', 一つ: 'ヒトツ', 二つ: 'フタツ', 三つ: 'ミッツ', 四つ: 'ヨッツ',
  五つ: 'イツツ', 六つ: 'ムッツ', 七つ: 'ナナツ', 八つ: 'ヤッツ', 九つ: 'ココノツ', 二十歳: 'ハタチ',
  今朝: 'ケサ', 大人: 'オトナ', 昨夜: 'ユウベ',
};
const MAX_COMPOUND = 3;

function mergeCompounds(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    let merged = false;
    for (let n = Math.min(MAX_COMPOUND, tokens.length - i); n >= 2; n--) {
      const surface = tokens.slice(i, i + n).map((t) => t.surface_form).join('');
      const reading = COMPOUND_READINGS[surface];
      if (reading) {
        out.push({ surface_form: surface, reading, basic_form: surface, pos: tokens[i].pos });
        i += n - 1;
        merged = true;
        break;
      }
    }
    if (!merged) out.push(tokens[i]);
  }
  return out;
}

/**
 * Align a hiragana reading with a written form that may contain okurigana.
 * Returns an array of strings (plain kana kept as-is) and [kanjiRun, reading] pairs,
 * or null if no reliable alignment exists.
 */
export function align(surface, hira) {
  const segs = surface.split(KANJI_RUN_SPLIT_RE).filter((s) => s !== '');
  const isKanjiSeg = (s) => KANJI_RUN_SPLIT_RE.test(s) && s.replace(KANJI_RUN_SPLIT_RE, '') === '';
  const kinds = segs.map(isKanjiSeg);
  if (kinds.length === 1 && kinds[0]) return [[surface, hira]];
  let pattern = '^';
  kinds.forEach((isK, idx) => {
    if (isK) pattern += idx === kinds.length - 1 ? '(.+)' : '(.+?)';
    else pattern += escapeRe(kataToHira(segs[idx]));
  });
  pattern += '$';
  const m = new RegExp(pattern, 'u').exec(hira);
  if (!m) return null;
  const parts = [];
  let g = 1;
  segs.forEach((s, idx) => parts.push(kinds[idx] ? [s, m[g++]] : s));
  return parts;
}

/** items: array of plain strings, {sp:true} bunsetsu breaks, and {s, r, b, p} token objects (kanji-bearing tokens only). */
export function tokensToItems(rawTokens) {
  const tokens = mergeCompounds(rawTokens);
  const items = [];
  const pushPlain = (s) => {
    if (typeof items[items.length - 1] === 'string') items[items.length - 1] += s;
    else items.push(s);
  };
  let prev = null;
  for (const t of tokens) {
    if (prev && bunsetsuBreak(prev, t)) items.push({ sp: true });
    prev = t;
    const surface = t.surface_form;
    if (!hasKanji(surface)) { pushPlain(surface); continue; }
    let reading = TOKEN_OVERRIDES[surface] && t.reading === 'ニッポン' ? TOKEN_OVERRIDES[surface] : t.reading;
    if (!reading || reading === '*') { pushPlain(surface); continue; }
    const hira = kataToHira(reading);
    if (!HIRAGANA_ONLY_RE.test(hira)) { pushPlain(surface); continue; }
    const parts = align(surface, hira);
    if (!parts) { pushPlain(surface); continue; } // cannot align reliably -> leave untouched
    items.push({ s: surface, r: hira, b: t.basic_form && t.basic_form !== '*' ? t.basic_form : surface, p: parts });
  }
  return items;
}

/** Split long text at sentence boundaries so the lattice stays small. */
export function chunkText(text, max = 400) {
  if (text.length <= max) return [text];
  const out = [];
  let buf = '';
  for (const piece of text.split(/(?<=[。！？!?\n])/u)) {
    if (buf && buf.length + piece.length > max) { out.push(buf); buf = ''; }
    buf += piece;
    while (buf.length > max * 2) { out.push(buf.slice(0, max)); buf = buf.slice(max); }
  }
  if (buf) out.push(buf);
  return out;
}

const isSpace = (it) => it && typeof it === 'object' && it.sp;

/** Plain-text rendering used by tests: 今日(きょう)は... */
export function itemsToParenText(items) {
  return items.map((it) => typeof it === 'string' ? it : isSpace(it) ? '' : it.p.map((p) => typeof p === 'string' ? p : `${p[0]}(${p[1]})`).join('')).join('');
}

/** Hiragana replacement rendering used by tests: きょうは がっこうに いきます。 */
export function itemsToReplaceText(items) {
  return items.map((it) => typeof it === 'string' ? it : isSpace(it) ? ' ' : it.r).join('');
}
