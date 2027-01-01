import type { EmbedFn } from '../../src/llm/ollama';

const DIMENSIONS = 256;

/** Turns a word into a position from 0 to 255. The same word always gets the same position. */
function position(word: string): number {
  let hash = 0;
  for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) % 100_003;
  return hash % DIMENSIONS;
}

/**
 * A pretend embedding model for tests. It counts words: texts that share words end up pointing
 * the same way, texts that share none are unrelated. Real models understand meaning; this one
 * only matches words, but that is enough to test the code around it, and it needs no Ollama.
 */
export function fakeEmbedOne(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) vector[position(word)] += 1;
  const length = Math.sqrt(vector.reduce((sum, n) => sum + n * n, 0));
  return length === 0 ? vector : vector.map((n) => n / length);
}

export const fakeEmbed: EmbedFn = async (texts) => texts.map(fakeEmbedOne);

/** Little words that say nothing about a topic. A real embedding model is not fooled by them. */
const FILLER = new Set(
  'a an the is are was of in on to do does did what who whom how where when which should be all for into near by from it that this and or'.split(
    ' ',
  ),
);

/**
 * Like fakeEmbed, but it ignores little words such as "the" and "is". The plain fake counts every
 * word, so two unrelated sentences that both contain "the" look a little alike, which a real model
 * would not do. The evals use this one so they measure the search, not the fake's weakness.
 */
export const fakeEmbedContentWords: EmbedFn = async (texts) =>
  texts.map((text) =>
    fakeEmbedOne(
      (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => !FILLER.has(word)).join(' '),
    ),
  );
