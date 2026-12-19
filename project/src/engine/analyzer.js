// Kuromoji.js wrapper: morphological analysis (IPADIC) -> furigana items.
import kuromoji from 'kuromoji';
import { tokensToItems, chunkText } from './furigana.js';

let tokenizerPromise = null;
let state = 'idle'; // idle | loading | ready | error
let lastError = null;

export function initAnalyzer(dicPath) {
  if (tokenizerPromise) return tokenizerPromise;
  state = 'loading';
  tokenizerPromise = new Promise((resolve, reject) => {
    kuromoji.builder({ dicPath }).build((err, tokenizer) => {
      if (err) { state = 'error'; lastError = String(err); reject(err); } else { state = 'ready'; resolve(tokenizer); }
    });
  });
  return tokenizerPromise;
}
export const analyzerStatus = () => ({ state, error: lastError });

export async function tokenize(text) {
  const tk = await tokenizerPromise;
  return tk.tokenize(text);
}

export async function analyze(text) {
  const tk = await tokenizerPromise;
  const tokens = [];
  for (const chunk of chunkText(text)) tokens.push(...tk.tokenize(chunk));
  return tokensToItems(tokens);
}
