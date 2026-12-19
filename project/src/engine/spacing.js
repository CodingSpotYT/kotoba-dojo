// Bunsetsu-style spacing for hiragana replacement mode.
// Spaces go between phrases (content word + its particles/auxiliaries), never between a word
// and the particles or endings that belong to it.

const PUNCT_RE = /^[\s。、．，,！？!?…・：；:;「」『』（）()【】[\]［］｛｝{}〈〉《》"'"]+$/u;
const CLOSE_RE = /^[」』）\)】\]］｝}〉》]/u;
const SURU_RE = /^(する|できる|なさる|いたす)$/;

const isPunct = (t) => t.pos === '記号' || PUNCT_RE.test(t.surface_form || '');
const isClose = (t) => CLOSE_RE.test(t.surface_form || '');
const detail = (t) => t.pos_detail_1 || t.d1 || '';

function isSuru(t) {
  if (t.pos !== '動詞') return false;
  const b = t.basic_form && t.basic_form !== '*' ? t.basic_form : t.surface_form;
  return SURU_RE.test(b);
}

/** True when `curr` begins a new bunsetsu and a space should be inserted before it. */
export function bunsetsuBreak(prev, curr) {
  if (!prev || !curr) return false;
  if (isPunct(curr) || isClose(curr)) return false;
  if (isPunct(prev)) return !isClose(curr);
  if (curr.pos === '助詞' || curr.pos === '助動詞') return false;
  if (detail(curr) === '接尾' || detail(curr) === '非自立') return false;
  if (curr.pos === '動詞' && detail(curr) === '接尾') return false;
  if (prev.pos === '接頭詞' || prev.pos === '連体詞') return false;
  if (prev.pos === '名詞' && curr.pos === '名詞') return false;
  if (prev.pos === '名詞' && isSuru(curr)) return false;
  return true;
}

/** Readings (or surfaces) joined with bunsetsu spaces. `readingOf(token)` returns the kana form. */
export function joinBunsetsu(tokens, readingOf) {
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    if (i && bunsetsuBreak(tokens[i - 1], tokens[i])) out += ' ';
    out += readingOf(tokens[i]);
  }
  return out;
}
