// Script detection and kana helpers shared by every module.
// "Detection" kanji excludes the iteration/closing marks; "run" kanji includes them so that
// 人々 or 〆切 are aligned as one run.
export const KANJI_CLASS = '\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF';
export const KANJI_RUN_CLASS = KANJI_CLASS + '\\u3005\\u3006\\u30F6';
export const HAS_KANJI_RE = new RegExp('[' + KANJI_CLASS + ']');
export const KANJI_RUN_SPLIT_RE = new RegExp('([' + KANJI_RUN_CLASS + ']+)');
export const JP_RE = /[\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3005\u3006\uFF66-\uFF9F]/;
export const HIRAGANA_ONLY_RE = /^[\u3041-\u3096\u30FC]+$/;

export const hasKanji = (s) => HAS_KANJI_RE.test(s);
export const hasJapanese = (s) => JP_RE.test(s);

export function kataToHira(s) {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    out += c >= 0x30A1 && c <= 0x30F6 ? String.fromCodePoint(c - 0x60) : ch;
  }
  return out;
}
export function hiraToKata(s) {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    out += c >= 0x3041 && c <= 0x3096 ? String.fromCodePoint(c + 0x60) : ch;
  }
  return out;
}
export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
