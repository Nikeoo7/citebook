import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from '../src/search/vectors';

describe('cosineSimilarity', () => {
  it('is 1 for arrows that point the same way', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBe(1);
  });

  it('is 1 even when one arrow is much longer: only the direction counts', () => {
    expect(cosineSimilarity([1, 2, 3], [10, 20, 30])).toBeCloseTo(1, 10);
  });

  it('is 0 for arrows at a right angle (unrelated)', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it('is -1 for arrows that point opposite ways', () => {
    expect(cosineSimilarity([1, 2], [-1, -2])).toBeCloseTo(-1, 10);
  });

  it('gives the value you get on paper: [1, 0] against [1, 1] is about 0.7071', () => {
    expect(cosineSimilarity([1, 0], [1, 1])).toBeCloseTo(Math.SQRT1_2, 10);
  });

  it('does not depend on the order of the two arrows', () => {
    const a = [0.3, -0.2, 0.9];
    const b = [0.1, 0.8, -0.4];

    expect(cosineSimilarity(a, b)).toBeCloseTo(cosineSimilarity(b, a), 12);
  });

  it('is 0 when an arrow has no length, instead of dividing by zero', () => {
    expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([1, 2, 3], [0, 0, 0])).toBe(0);
    expect(cosineSimilarity([0, 0], [0, 0])).toBe(0);
  });

  it('never goes outside -1 and 1, even with rounding in the last digits', () => {
    const v = Array.from({ length: 384 }, (_, i) => Math.sin(i) * 0.1);

    const similarity = cosineSimilarity(v, v);

    expect(similarity).toBeLessThanOrEqual(1);
    expect(similarity).toBeGreaterThanOrEqual(-1);
  });

  it('refuses arrows of different sizes', () => {
    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(RangeError);
  });
});
