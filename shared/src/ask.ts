/**
 * One passage the answer was built from. The number is what the model writes in its answer, like
 * [1], and what the screen shows next to the passage, so a reader can check the claim.
 */
export interface Source {
  /** 1, 2, 3... in the order the passages were given to the model. */
  number: number;
  documentId: string;
  documentTitle: string;
  /** Which chunk of the document this is (0 is the first). */
  chunkIndex: number;
  /** The passage itself, exactly as it was shown to the model. */
  text: string;
  /** Cosine closeness to the question: 1 means the same meaning, around 0 means unrelated. */
  score: number;
}

/** The numbers the answer cites, like [1] and [3]. Only numbers that match a real source count. */
export function citedNumbers(answer: string, sources: Source[]): number[] {
  const known = new Set(sources.map((source) => source.number));
  const found = new Set<number>();
  for (const match of answer.matchAll(/\[(\d{1,3})\]/g)) {
    const number = Number(match[1]);
    if (known.has(number)) found.add(number);
  }
  return [...found].sort((a, b) => a - b);
}
