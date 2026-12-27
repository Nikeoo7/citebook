import type { Chunk } from '@citebook/shared';

export interface ChunkOptions {
  /** The most characters one chunk may have. */
  maxChars: number;
  /** How many characters a chunk repeats from the end of the one before it. */
  overlap: number;
}

/**
 * About 500 characters is roughly 100 to 125 tokens: a short paragraph. Small enough that the
 * embedding model (Step 5) can read the whole chunk, and that a few chunks fit on the answer
 * model's small desk (Step 6). The overlap repeats the end of one chunk at the start of the next,
 * so a sentence that falls on the border is still whole in at least one of them.
 */
export const CHUNK_SETTINGS: ChunkOptions = { maxChars: 500, overlap: 80 };

/**
 * Makes line endings the same everywhere, so character positions mean the same thing on every
 * computer. Safe to run twice: the second run changes nothing.
 */
export function normalizeText(text: string): string {
  return text
    .replace(/^\uFEFF/, '') // the invisible mark some editors put at the start of a file
    .replace(/\r\n?/g, '\n') // Windows (\r\n) and old Mac (\r) line endings become \n
    .replace(/\n{3,}/g, '\n\n') // many blank lines become one
    .trim();
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);

/** Where a sentence ends: a full stop, "!" or "?" followed by a space or a new line. */
const SENTENCE_ENDINGS = ['. ', '! ', '? ', '.\n', '!\n', '?\n'];

/**
 * Decides where to cut a chunk that starts at `start` and may run up to `limit`.
 * It looks only in the second half of the window (so chunks do not get tiny) and prefers,
 * in this order: the end of a paragraph, the end of a sentence, the end of a word.
 * If there is none (one very long word), it cuts at the limit.
 */
function findCut(text: string, start: number, limit: number): number {
  const window = text.slice(start, limit);
  const earliest = Math.floor(window.length / 2);

  const paragraph = window.lastIndexOf('\n\n');
  if (paragraph >= earliest) return start + paragraph + 2;

  const sentence = Math.max(...SENTENCE_ENDINGS.map((ending) => window.lastIndexOf(ending)));
  if (sentence >= earliest) return start + sentence + 2;

  const space = Math.max(window.lastIndexOf(' '), window.lastIndexOf('\n'));
  if (space >= earliest) return start + space + 1;

  return limit;
}

/**
 * Moves `position` forward to the start of a word, so a chunk does not begin in the middle of
 * one. It never moves past `end`. A position that is already at a word start stays.
 */
function toWordStart(text: string, position: number, end: number): number {
  if (position >= end || isSpace(text[position - 1])) return position;
  let i = position;
  while (i < end && !isSpace(text[i])) i++; // finish the word we are inside
  while (i < end && isSpace(text[i])) i++; // skip the space after it
  return i;
}

/**
 * Splits a document into chunks of at most `maxChars` characters, each repeating the last
 * `overlap` characters of the one before it.
 *
 * Every chunk's `text` is exactly `normalizeText(text).slice(start, end)`.
 */
export function chunkText(input: string, options: ChunkOptions = CHUNK_SETTINGS): Chunk[] {
  const { maxChars, overlap } = options;
  if (!Number.isInteger(maxChars) || maxChars < 10) {
    throw new RangeError('maxChars must be a whole number, at least 10');
  }
  // Less than half, so every new chunk starts after the previous one started: no endless loop.
  if (!Number.isInteger(overlap) || overlap < 0 || overlap * 2 >= maxChars) {
    throw new RangeError(
      'overlap must be a whole number, at least 0 and less than half of maxChars',
    );
  }

  const text = normalizeText(input);
  const chunks: Chunk[] = [];
  let start = 0;

  while (start < text.length) {
    const limit = Math.min(start + maxChars, text.length);
    const end = limit === text.length ? limit : findCut(text, start, limit);

    // Leave out spaces and new lines at both ends, but remember the real positions.
    let from = start;
    let to = end;
    while (from < to && isSpace(text[from])) from++;
    while (to > from && isSpace(text[to - 1])) to--;

    // A chunk that adds nothing new (only spaces came after the last chunk) is skipped.
    const lastEnd = chunks.length > 0 ? chunks[chunks.length - 1].end : 0;
    if (to > from && to > lastEnd) {
      chunks.push({ index: chunks.length, text: text.slice(from, to), start: from, end: to });
    }

    if (end >= text.length) break;
    // The next chunk starts a little before this one ended: that is the overlap.
    // If this chunk holds less text than the overlap (it was mostly spaces), there is nothing
    // worth repeating, and starting inside it would only copy it again.
    const next = toWordStart(text, end - overlap, end);
    start = next <= from ? end : next;
  }

  return chunks;
}
