// Context-aware lookups: find the word under a character offset, or the longest match for a string.
import { tokenize } from './analyzer.js';
import { lookupFirst } from './dictionary.js';
import { kataToHira } from '../shared/kana.js';

const isContent = (t) => !/^(記号)$/.test(t.pos);

/** text + character offset -> longest dictionary match starting at the token under the offset. */
export async function lookupAt(text, offset) {
  const WIN = 120;
  const start = Math.max(0, offset - WIN);
  const slice = text.slice(start, offset + WIN);
  const rel = offset - start;
  const tokens = await tokenize(slice);
  let i = tokens.findIndex((t) => {
    const p = t.word_position - 1;
    return rel >= p && rel < p + t.surface_form.length;
  });
  if (i < 0) return { term: null, entries: [] };
  if (!isContent(tokens[i])) return { term: null, entries: [] };
  for (let j = Math.min(tokens.length - 1, i + 4); j >= i; j--) {
    const head = tokens.slice(i, j).map((t) => t.surface_form).join('');
    const last = tokens[j];
    const cands = [head + last.surface_form];
    if (last.basic_form && last.basic_form !== '*') cands.push(head + last.basic_form);
    const hit = await lookupFirst(cands);
    if (hit.entries.length) {
      const reading = tokens.slice(i, j + 1).map((t) => (t.reading && t.reading !== '*' ? kataToHira(t.reading) : t.surface_form)).join('');
      return { ...hit, surface: tokens.slice(i, j + 1).map((t) => t.surface_form).join(''), reading };
    }
  }
  return { term: null, entries: [] };
}

/** Free text (selection / popup search). Exact first, then tokenize and use the first word. */
export async function lookupText(raw) {
  const text = raw.trim();
  if (!text) return { term: null, entries: [] };
  let hit = await lookupFirst([text, kataToHira(text)]);
  if (hit.entries.length) return { ...hit, surface: text };
  const tokens = await tokenize(text);
  if (!tokens.length) return { term: null, entries: [] };
  return lookupAt(text, tokens[0].word_position - 1);
}

/** Token data from a rendered ruby element (surface + dictionary form + reading). */
export async function lookupToken({ surface, basic, reading }) {
  const hit = await lookupFirst([surface, basic, reading]);
  return { ...hit, surface, reading };
}
