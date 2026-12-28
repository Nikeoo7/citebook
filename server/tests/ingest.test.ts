import { describe, expect, it, vi } from 'vitest';
import { ingestDocument } from '../src/documents/ingest';
import { fakeEmbed } from './helpers/fake-embed';

const text = Array.from({ length: 8 }, (_, i) => `Paragraph ${i} says something short.`).join(
  '\n\n',
);
const small = { maxChars: 100, overlap: 10 };

describe('ingestDocument', () => {
  it('tidies the text, trims the title, and gives every chunk its embedding', async () => {
    const ready = await ingestDocument(
      { title: '  Notes  ', text: `\r\n${text}\r\n` },
      fakeEmbed,
      small,
    );

    expect(ready.title).toBe('Notes');
    expect(ready.text).toBe(text);
    expect(ready.chunks.length).toBeGreaterThan(2);
    for (const chunk of ready.chunks) {
      expect(ready.text.slice(chunk.start, chunk.end)).toBe(chunk.text);
      expect(chunk.embedding).toHaveLength(256);
    }
  });

  it('embeds all the chunks in one go, and the vectors belong to the right chunks', async () => {
    const embed = vi.fn(fakeEmbed);

    const ready = await ingestDocument({ title: 'Notes', text }, embed, small);

    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0][0]).toEqual(ready.chunks.map((chunk) => chunk.text));
    const expected = await fakeEmbed(ready.chunks.map((chunk) => chunk.text));
    expect(ready.chunks.map((chunk) => chunk.embedding)).toEqual(expected);
  });

  it('uses the normal chunk settings when none are given', async () => {
    const ready = await ingestDocument({ title: 'Short', text: 'A short text.' }, fakeEmbed);

    expect(ready.chunks).toHaveLength(1);
  });

  it('does not ask for embeddings when the text has no words', async () => {
    const embed = vi.fn(fakeEmbed);

    const ready = await ingestDocument({ title: 'Empty', text: ' \n\t ' }, embed);

    expect(ready.chunks).toEqual([]);
    expect(embed).not.toHaveBeenCalled();
  });

  it('passes on the failure when embedding fails', async () => {
    const embed = async () => {
      throw new Error('Ollama is down');
    };

    await expect(ingestDocument({ title: 'Notes', text }, embed, small)).rejects.toThrow(
      'Ollama is down',
    );
  });

  it('refuses when the number of vectors does not match the number of chunks', async () => {
    const embed = async () => [[1, 2, 3]];

    await expect(ingestDocument({ title: 'Notes', text }, embed, small)).rejects.toThrow(
      /embeddings for/,
    );
  });
});
