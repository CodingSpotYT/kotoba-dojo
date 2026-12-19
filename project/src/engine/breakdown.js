// Sentence / phrase breakdown for the definition panel: tokens, readings, particles,
// bunsetsu structure and dictionary glosses. Translation is added by the offscreen document.
import { tokenize } from './analyzer.js';
import { lookupFirst } from './dictionary.js';
import { kataToHira } from '../shared/kana.js';
import { bunsetsuBreak } from './spacing.js';

const POS_EN = {
  名詞: 'noun', 動詞: 'verb', 形容詞: 'i-adjective', 副詞: 'adverb', 連体詞: 'adnominal',
  接続詞: 'conjunction', 感動詞: 'interjection', 助詞: 'particle', 助動詞: 'auxiliary',
  接頭詞: 'prefix', 記号: 'punctuation', フィラー: 'filler',
};

const PARTICLE = {
  は: 'topic marker: sets what the sentence is about',
  が: 'subject marker: marks who or what performs the action or is described',
  を: 'object marker: marks the direct object of a verb',
  に: 'target marker: time, destination, recipient, or indirect object',
  へ: 'direction marker: toward a place',
  で: 'context marker: place of action, means, or cause',
  と: 'and / with / quotation marker',
  も: 'also, too; replaces は/が/を',
  の: 'possessive or noun-linking particle',
  から: 'from; because',
  まで: 'until, as far as',
  より: 'than; from (formal)',
  や: 'and (incomplete list)',
  か: 'question marker, or “or”',
  ね: 'seeking agreement: “…right?”',
  よ: 'assertive emphasis: informing the listener',
  よね: 'seeking agreement with emphasis',
  な: 'sentence-final particle; also prohibition after a verb',
  ぞ: 'strong masculine emphasis',
  ぜ: 'casual masculine emphasis',
  わ: 'soft sentence-final particle',
  さ: 'casual assertion',
  ば: 'conditional “if”',
  て: 'te-form connector: links clauses or forms progressive/request patterns',
  ので: 'because; since',
  のに: 'although; even though',
  けど: 'but; although',
  けれど: 'but; although',
  けれども: 'but; although',
  し: 'and; listing reasons',
  ても: 'even if; even though',
  たり: 'doing things like…',
  ながら: 'while; although',
  ばかり: 'only; just did',
  だけ: 'only; just',
  しか: 'only (with a negative verb)',
  ほど: 'extent; to the degree that',
  くらい: 'approximately; to the extent',
  ぐらい: 'approximately; to the extent',
  など: 'and so on; etc.',
  って: 'casual quotation or topic marker',
  とか: 'and the like; or something',
};

const SUPPORT = {
  いる: 'progressive or resultant state: “is doing / is in a state”',
  ある: 'existence, or completion after a te-form',
  くる: 'movement toward the speaker, or a change that has come about',
  いく: 'movement away, or continuation into the future',
  行く: 'movement away, or continuation into the future',
  しまう: 'completion or regret: “end up doing”',
  みる: 'try doing',
  見る: 'try doing',
  おく: 'do in advance; leave as is',
  ください: 'please do',
  下さる: 'please do (honorific)',
  あげる: 'do for someone',
  くれる: 'someone does for the speaker',
  もらう: 'receive the favor of someone doing',
};

const AUX = {
  ます: 'polite verb ending',
  です: 'polite copula: “is / am / are”',
  だ: 'plain copula: “is / am / are”',
  た: 'past tense / completed action',
  ない: 'negative: “not”',
  ぬ: 'classical / literary negative',
  ん: 'casual negative (from ぬ)',
  う: 'volitional: “let’s / I will”',
  よう: 'volitional: “let’s / I will”',
  たい: 'desire: “want to”',
  れる: 'passive or potential',
  られる: 'passive or potential',
  せる: 'causative: “make / let someone do”',
  させる: 'causative: “make / let someone do”',
  らしい: 'hearsay or appearance: “seems / I hear”',
  みたい: 'appearance: “looks like”',
  そう: 'appearance or hearsay',
  べき: 'should; ought to',
  まい: 'negative volitional: “will not”',
};

const readingOf = (t) => (t.reading && t.reading !== '*' ? kataToHira(t.reading) : t.surface_form);
const basicOf = (t) => (t.basic_form && t.basic_form !== '*' ? t.basic_form : t.surface_form);

function posLabel(t) {
  if (t.pos === '名詞' && t.pos_detail_1 === '形容動詞語幹') return 'na-adjective';
  if (t.pos === '名詞' && t.pos_detail_1 === 'サ変接続') return 'verbal noun';
  if (t.pos === '名詞' && t.pos_detail_1 === '副詞可能') return 'adverbial noun';
  if (t.pos_detail_1 === '接尾') return (POS_EN[t.pos] || t.pos) + ' suffix';
  if (t.pos_detail_1 === '非自立') return 'supporting ' + (POS_EN[t.pos] || t.pos);
  return POS_EN[t.pos] || t.pos;
}

function roleOf(tokens) {
  const last = [...tokens].reverse().find((t) => t.pos !== '記号') || tokens[tokens.length - 1];
  if (!last) return 'phrase';
  if (last.surface_form === 'は' || last.basic_form === 'は') return 'topic';
  if (last.surface_form === 'が') return 'subject';
  if (last.surface_form === 'を') return 'object';
  if (last.surface_form === 'に' || last.surface_form === 'へ') return 'target';
  if (last.surface_form === 'で') return 'context';
  if (last.surface_form === 'の') return 'modifier';
  if (last.surface_form === 'と') return 'quote / with';
  if (last.surface_form === 'も') return 'also';
  if (last.surface_form === 'から') return 'from / because';
  if (last.surface_form === 'まで') return 'until';
  if (tokens.some((t) => t.pos === '動詞' || t.pos === '形容詞' || t.pos === '助動詞')) return 'predicate';
  if (tokens.some((t) => t.pos === '接続詞')) return 'conjunction';
  return 'phrase';
}

function noteFor(t) {
  if (t.pos === '助詞') {
    if (t.surface_form === 'で' && t.pos_detail_1 === '接続助詞') return 'te-form of だ: links a na-adjective or noun to the next clause';
    return PARTICLE[t.surface_form] || PARTICLE[basicOf(t)] || 'particle';
  }
  if (t.pos === '助動詞') return AUX[t.surface_form] || AUX[basicOf(t)] || 'auxiliary / inflection';
  if (t.pos_detail_1 === '非自立') return SUPPORT[t.surface_form] || SUPPORT[basicOf(t)] || 'supporting verb / adjective';
  return '';
}

async function glossFor(t) {
  if (t.pos === '助詞' || t.pos === '助動詞' || t.pos === '記号' || t.pos_detail_1 === '非自立') return [];
  const inflected = t.pos === '動詞' || t.pos === '形容詞';
  const hit = await lookupFirst(inflected ? [basicOf(t), t.surface_form, readingOf(t)] : [t.surface_form, basicOf(t), readingOf(t)]);
  const sense = hit.entries[0] && hit.entries[0].senses[0];
  return sense ? sense.gloss.slice(0, 4) : [];
}

function groupPhrases(tokens) {
  const phrases = [];
  let cur = [];
  tokens.forEach((t, i) => {
    if (i && bunsetsuBreak(tokens[i - 1], t) && cur.length) {
      phrases.push(cur);
      cur = [];
    }
    cur.push(t);
  });
  if (cur.length) phrases.push(cur);
  return phrases.map((group) => ({
    text: group.map((t) => t.surface_form).join(''),
    reading: group.map(readingOf).join(''),
    role: roleOf(group),
  }));
}

export async function breakdownText(raw) {
  const text = String(raw || '').trim();
  if (!text) return { text: '', reading: '', tokens: [], phrases: [], wordLike: false };
  const tokens = await tokenize(text);
  const exact = await lookupFirst([text, kataToHira(text)]);
  const lexical = tokens.filter((t) => t.pos !== '記号');
  const wordLike = !!(exact.entries.length && lexical.length <= 2) || lexical.length <= 1;
  const items = [];
  for (const t of tokens) {
    items.push({
      surface: t.surface_form,
      reading: readingOf(t),
      basic: basicOf(t),
      pos: t.pos,
      posLabel: posLabel(t),
      note: noteFor(t),
      gloss: await glossFor(t),
    });
  }
  return {
    text,
    reading: tokens.map(readingOf).join(''),
    tokens: items,
    phrases: groupPhrases(tokens),
    wordLike,
    word: wordLike ? { ...exact, surface: text, reading: tokens.map(readingOf).join('') } : null,
  };
}
