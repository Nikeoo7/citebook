import { describe, expect, it } from 'vitest';
import { citedNumbers, type Source } from '../src/index';

const source = (number: number): Source => ({
  number,
  documentId: 'd',
  documentTitle: 'T',
  chunkIndex: 0,
  text: 'text',
  score: 0.5,
});

describe('citedNumbers', () => {
  const sources = [source(1), source(2), source(3)];

  it('finds the numbers the answer cites, once each, in order', () => {
    expect(citedNumbers('Cats sleep a lot [3]. They nap [1]. Really [3].', sources)).toEqual([
      1, 3,
    ]);
  });

  it('ignores numbers that match no source (a model can invent them)', () => {
    expect(citedNumbers('See [7] and [2].', sources)).toEqual([2]);
  });

  it('ignores brackets that are not citations', () => {
    expect(citedNumbers('An array a[0] or [abc] or [1 2]', sources)).toEqual([]);
  });

  it('finds nothing when there are no sources', () => {
    expect(citedNumbers('See [1].', [])).toEqual([]);
  });
});
