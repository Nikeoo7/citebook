import { describe, expect, it } from 'vitest';
import { CHUNK_SETTINGS, chunkText, normalizeText } from '../src/documents/chunker';

describe('normalizeText', () => {
  it('makes every kind of line ending the same', () => {
    expect(normalizeText('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
  });

  it('turns many blank lines into one, and trims the ends', () => {
    expect(normalizeText('\n\n  one\n\n\n\n\ntwo  \n\n')).toBe('one\n\ntwo');
  });

  it('removes the invisible mark some editors put at the start of a file', () => {
    expect(normalizeText('\uFEFFHello')).toBe('Hello');
  });

  it('changes nothing the second time', () => {
    const once = normalizeText('a\r\n\r\n\r\n\r\nb  ');
    expect(normalizeText(once)).toBe(once);
  });
});

describe('chunkText: simple cases', () => {
  it('gives no chunks for empty or blank text', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n\t ')).toEqual([]);
  });

  it('keeps a short text as one chunk, with its position', () => {
    expect(chunkText('Hello world.')).toEqual([
      { index: 0, text: 'Hello world.', start: 0, end: 12 },
    ]);
  });

  it('uses the settings in CHUNK_SETTINGS when none are given', () => {
    const text = 'word '.repeat(400); // 2000 characters
    const chunks = chunkText(text);

    expect(chunks.length).toBeGreaterThan(3);
    expect(Math.max(...chunks.map((chunk) => chunk.text.length))).toBeLessThanOrEqual(
      CHUNK_SETTINGS.maxChars,
    );
  });

  it('cuts at the end of a paragraph when there is one in range', () => {
    const text = 'First paragraph here.\n\nSecond paragraph goes on and on.';
    const chunks = chunkText(text, { maxChars: 40, overlap: 0 });

    expect(chunks[0].text).toBe('First paragraph here.');
    expect(chunks[1].text.startsWith('Second')).toBe(true);
  });

  it('cuts at the end of a sentence when there is no paragraph', () => {
    const text = 'The quick brown fox jumps. Then it rests for a good while.';
    const chunks = chunkText(text, { maxChars: 40, overlap: 0 });

    expect(chunks[0].text).toBe('The quick brown fox jumps.');
  });

  it('cuts between words when there is no sentence end', () => {
    const text = 'alpha beta gamma delta epsilon zeta eta theta iota kappa';
    const chunks = chunkText(text, { maxChars: 20, overlap: 0 });

    for (const chunk of chunks) {
      for (const word of chunk.text.split(' ')) {
        expect(text.split(' ')).toContain(word); // no word was cut in two
      }
    }
  });

  it('cuts a word that is longer than a whole chunk, because there is no other choice', () => {
    const chunks = chunkText('x'.repeat(50), { maxChars: 20, overlap: 0 });

    expect(chunks.map((chunk) => chunk.text.length)).toEqual([20, 20, 10]);
  });
});

describe('chunkText: overlap', () => {
  const text =
    'Cats sleep a lot. Dogs chase balls. Birds sing at dawn. Fish swim in circles. Frogs jump high.';

  it('repeats the end of one chunk at the start of the next', () => {
    const chunks = chunkText(text, { maxChars: 40, overlap: 15 });

    expect(chunks.length).toBeGreaterThan(1);
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].start).toBeLessThan(chunks[i - 1].end); // they share some characters
      const shared = text.slice(chunks[i].start, chunks[i - 1].end);
      expect(chunks[i - 1].text.endsWith(shared)).toBe(true);
      expect(chunks[i].text.startsWith(shared)).toBe(true);
    }
  });

  it('shares nothing when the overlap is 0', () => {
    const chunks = chunkText(text, { maxChars: 40, overlap: 0 });

    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].start).toBeGreaterThanOrEqual(chunks[i - 1].end);
    }
  });

  it('starts the next chunk at the start of a word, not in the middle of one', () => {
    const chunks = chunkText(text, { maxChars: 40, overlap: 15 });

    for (const chunk of chunks.slice(1)) {
      expect(text[chunk.start - 1]).toMatch(/\s/);
    }
  });
});

describe('chunkText: promises that always hold', () => {
  /** A repeatable "random" generator, so a failing case can be replayed. */
  function makeRandom(seed: number) {
    let state = seed;
    return () => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
  }

  function randomText(random: () => number) {
    const pieces = [
      'alpha',
      'be',
      'gamma.',
      'd',
      'epsilon!',
      'zeta?',
      'supercalifragilistic',
      ' ',
      ' ',
      '\n',
      '\n\n',
      '\r\n',
      '日本語',
    ];
    let out = '';
    const length = Math.floor(random() * 300);
    for (let i = 0; i < length; i++) out += pieces[Math.floor(random() * pieces.length)] + ' ';
    return out;
  }

  it.each(Array.from({ length: 60 }, (_, i) => i + 1))(
    'for random text number %i: pieces are exact, ordered, small, and nothing is lost',
    (seed) => {
      const random = makeRandom(seed);
      const maxChars = 10 + Math.floor(random() * 60);
      const overlap = Math.floor(random() * (maxChars / 2 - 0.01));
      const normalized = normalizeText(randomText(random));

      const chunks = chunkText(normalized, { maxChars, overlap });

      chunks.forEach((chunk, i) => {
        expect(chunk.index).toBe(i);
        expect(chunk.text).toBe(normalized.slice(chunk.start, chunk.end)); // an exact piece
        expect(chunk.text.length).toBeLessThanOrEqual(maxChars);
        expect(chunk.text).toBe(chunk.text.trim()); // no spaces at the ends
        expect(chunk.text.length).toBeGreaterThan(0);
        if (i > 0) {
          expect(chunk.start).toBeGreaterThan(chunks[i - 1].start); // always moves forward
          expect(chunk.end).toBeGreaterThan(chunks[i - 1].end);
        }
      });

      // Every character that is not a space belongs to at least one chunk.
      for (let i = 0; i < normalized.length; i++) {
        if (/\s/.test(normalized[i])) continue;
        expect(chunks.some((chunk) => chunk.start <= i && i < chunk.end)).toBe(true);
      }
    },
  );

  it('gives the same chunks when the line endings are different', () => {
    const unix = 'One line.\nTwo line.\n\nThree line. '.repeat(20);
    const windows = unix.replace(/\n/g, '\r\n');
    const options = { maxChars: 60, overlap: 10 };

    expect(chunkText(windows, options)).toEqual(chunkText(unix, options));
  });
});

describe('chunkText: wrong settings', () => {
  it.each([
    ['a size that is too small', { maxChars: 5, overlap: 0 }],
    ['a size with decimals', { maxChars: 20.5, overlap: 0 }],
    ['a negative overlap', { maxChars: 100, overlap: -1 }],
    ['an overlap of half the size or more', { maxChars: 100, overlap: 50 }],
    ['an overlap with decimals', { maxChars: 100, overlap: 2.5 }],
  ])('refuses %s', (_name, options) => {
    expect(() => chunkText('some text', options)).toThrow(RangeError);
  });

  it('accepts the default settings', () => {
    expect(() => chunkText('some text', CHUNK_SETTINGS)).not.toThrow();
  });
});
