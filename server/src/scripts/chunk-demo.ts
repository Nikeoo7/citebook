/**
 * Shows how a text is split into chunks, so you can watch the rules work.
 *
 *   npm run chunks                          a small built-in example
 *   npm run chunks -- notes.md              your own file
 *   npm run chunks -- notes.md --size 200 --overlap 40
 *
 * The part of a chunk that repeats the end of the previous one is shown between [[ and ]].
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CHUNK_SETTINGS, chunkText, normalizeText } from '../documents/chunker.js';

const SAMPLE = `Cats sleep a lot. Dogs chase balls. Birds sing at dawn. Fish swim in circles. Frogs jump high.

A second paragraph starts here. It talks about something else entirely, so the chunker may cut before it.`;

function readOption(name: string, fallback: number): number {
  const at = process.argv.indexOf(`--${name}`);
  if (at === -1) return fallback;
  const value = Number(process.argv[at + 1]);
  if (!Number.isInteger(value)) {
    console.error(`--${name} needs a whole number, for example: --${name} ${fallback}`);
    process.exit(1);
  }
  return value;
}

const file = process.argv
  .slice(2)
  .find((arg, i, all) => !arg.startsWith('--') && !all[i - 1]?.startsWith('--'));
const maxChars = readOption('size', file ? CHUNK_SETTINGS.maxChars : 40);
const overlap = readOption('overlap', file ? CHUNK_SETTINGS.overlap : 12);

let text = SAMPLE;
if (file) {
  // npm runs this script from inside the server folder, but a path you type is meant relative to
  // the folder where you typed the command. npm remembers that folder in INIT_CWD.
  const path = resolve(process.env.INIT_CWD ?? process.cwd(), file);
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    console.error(`Could not read the file "${path}".`);
    process.exit(1);
  }
}

let chunks;
try {
  chunks = chunkText(text, { maxChars, overlap });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const normalized = normalizeText(text);
console.log(`${normalized.length} characters, chunks of at most ${maxChars}, overlap ${overlap}\n`);

chunks.forEach((chunk, i) => {
  const sharedLength = i > 0 ? Math.max(0, chunks[i - 1].end - chunk.start) : 0;
  const shown =
    sharedLength > 0
      ? `[[${chunk.text.slice(0, sharedLength)}]]${chunk.text.slice(sharedLength)}`
      : chunk.text;
  console.log(
    `#${chunk.index}  characters ${chunk.start}-${chunk.end}  (${chunk.text.length} long)`,
  );
  console.log(shown.replace(/\n/g, '⏎'));
  console.log();
});
console.log(`${chunks.length} chunks`);
