import { describe, expect, it } from 'vitest';
import { createMemoryStore, DocumentLimitError } from '../src/documents/store';

function counter() {
  let n = 0;
  return () => `doc-${++n}`;
}

const fixedDate = () => new Date('2026-12-27T10:00:00.000Z');

describe('createMemoryStore', () => {
  it('stores a document with its chunks, an id and the time it was added', async () => {
    const store = createMemoryStore({ newId: counter(), now: fixedDate });

    const doc = await store.add('  Notes  ', 'Some text to keep.');

    expect(doc).toEqual({
      id: 'doc-1',
      title: 'Notes', // spaces around the title are removed
      text: 'Some text to keep.',
      chunks: [{ index: 0, text: 'Some text to keep.', start: 0, end: 18 }],
      createdAt: '2026-12-27T10:00:00.000Z',
    });
  });

  it('keeps the text in its tidied form, so chunk positions point into it', async () => {
    const store = createMemoryStore();

    const doc = await store.add('Notes', '\r\nline one\r\n\r\n\r\n\r\nline two\r\n');

    expect(doc.text).toBe('line one\n\nline two');
    for (const chunk of doc.chunks) {
      expect(doc.text.slice(chunk.start, chunk.end)).toBe(chunk.text);
    }
  });

  it('uses the chunk settings it was given', async () => {
    const store = createMemoryStore({ chunk: { maxChars: 20, overlap: 0 } });

    const doc = await store.add('Notes', 'word '.repeat(20));

    expect(doc.chunks.length).toBeGreaterThan(3);
    expect(Math.max(...doc.chunks.map((c) => c.text.length))).toBeLessThanOrEqual(20);
  });

  it('lists documents in the order they were added', async () => {
    const store = createMemoryStore({ newId: counter() });
    await store.add('First', 'one');
    await store.add('Second', 'two');

    expect((await store.list()).map((d) => d.title)).toEqual(['First', 'Second']);
  });

  it('finds a document by id, and says nothing for an unknown id', async () => {
    const store = createMemoryStore({ newId: counter() });
    await store.add('First', 'one');

    expect((await store.get('doc-1'))?.title).toBe('First');
    expect(await store.get('nope')).toBeUndefined();
  });

  it('removes a document, and says whether there was one', async () => {
    const store = createMemoryStore({ newId: counter() });
    await store.add('First', 'one');

    expect(await store.remove('doc-1')).toBe(true);
    expect(await store.remove('doc-1')).toBe(false);
    expect(await store.list()).toEqual([]);
  });

  it('refuses a new document when it is full, and has room again after a removal', async () => {
    const store = createMemoryStore({ maxDocuments: 2, newId: counter() });
    await store.add('A', 'a');
    await store.add('B', 'b');

    await expect(store.add('C', 'c')).rejects.toBeInstanceOf(DocumentLimitError);
    expect(await store.list()).toHaveLength(2); // nothing was half-added

    await store.remove('doc-1');
    await expect(store.add('C', 'c')).resolves.toMatchObject({ title: 'C' });
  });

  it('gives different ids to different documents by default', async () => {
    const store = createMemoryStore();

    const a = await store.add('A', 'a');
    const b = await store.add('B', 'b');

    expect(a.id).not.toBe(b.id);
  });
});
