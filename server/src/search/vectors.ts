/**
 * How close are two meanings? Each piece of text becomes a list of numbers (a vector). Picture
 * each vector as an arrow. Arrows that point the same way mean similar things.
 *
 * Cosine similarity measures that direction:
 *   1  = the same direction (the same meaning)
 *   0  = at a right angle (unrelated)
 *  -1  = opposite directions
 *
 * The length of the arrow does not matter, only where it points.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) {
    throw new RangeError(`Vectors have different sizes (${a.length} and ${b.length})`);
  }

  let dot = 0; // how much the two arrows point the same way
  let lengthA = 0;
  let lengthB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    lengthA += a[i] * a[i];
    lengthB += b[i] * b[i];
  }
  if (lengthA === 0 || lengthB === 0) return 0; // an arrow with no length points nowhere

  const similarity = dot / (Math.sqrt(lengthA) * Math.sqrt(lengthB));
  // Rounding in the last digits can give 1.0000000000000002. Keep it inside the real range.
  return Math.max(-1, Math.min(1, similarity));
}
