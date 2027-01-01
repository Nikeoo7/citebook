import { describe, expect, it } from 'vitest';
import { ingestDocument, type NewDocument } from '../src/documents/ingest';
import { createMemoryStore, DocumentLimitError } from '../src/documents/store';
import { fakeEmbed, fakeEmbedOne } from './helpers/fake-embed';

function counter() {
  let n = 0;
  return () => `doc-${++n}`;
}

const fixedDate = () => new Date('2026-12-27T10:00:00.000Z');

/** A small document made by hand: one chunk per text. */
function handmade(title: string, ...texts: string[]): NewDocument {
  let start = 0;
  return {
    title,
    text: texts.join(' '),
    chunks: texts.map((text, index) => {
      const chunk = { index, text, start, end: start + text.length, embedding: fakeEmbedOne(text) };
      start += text.length + 1;
      return chunk;
    }),
  };
}

describe('createMemoryStore: keeping documents', () => {
  it('stores a document and hands back its summary: an id, the time, sizes, no text', async () => {
    const store = createMemoryStore({ newId: counter(), now: fixedDate });

    const doc = await store.add(handmade('Notes', 'Some text to keep.'));

    expect(doc).toEqual({
      id: 'doc-1',
      title: 'Notes',
      chars: 18,
      chunkCount: 1,
      createdAt: '2026-12-27T10:00:00.000Z',
    });
  });

  it('hands out a document with its chunks, and the chunks never carry vectors', async () => {
    const store = createMemoryStore({ newId: counter(), now: fixedDate });
    await store.add(handmade('Notes', 'Some text to keep.'));

    const detail = await store.get('doc-1');

    expect(detail?.document.title).toBe('Notes');
    expect(detail?.chunks).toEqual([{ index: 0, text: 'Some text to keep.', start: 0, end: 18 }]);
    expect(Object.keys(detail?.chunks[0] ?? {})).not.toContain('embedding');
  });

  it('says it keeps documents in memory', async () => {
    expect(await createMemoryStore().status()).toEqual({ kind: 'memory' });
  });

  it('lists documents in the order they were added', async () => {
    const store = createMemoryStore({ newId: counter() });
    await store.add(handmade('First', 'one'));
    await store.add(handmade('Second', 'two'));

    expect((await store.list()).map((d) => d.title)).toEqual(['First', 'Second']);
  });

  it('finds a document by id, and says nothing for an unknown id', async () => {
    const store = createMemoryStore({ newId: counter() });
    await store.add(handmade('First', 'one'));

    expect((await store.get('doc-1'))?.document.title).toBe('First');
    expect(await store.get('nope')).toBeUndefined();
  });

  it('removes a document, and says whether there was one', async () => {
    const store = createMemoryStore({ newId: counter() });
    await store.add(handmade('First', 'one'));

    expect(await store.remove('doc-1')).toBe(true);
    expect(await store.remove('doc-1')).toBe(false);
    expect(await store.list()).toEqual([]);
  });

  it('refuses a new document when it is full, and has room again after a removal', async () => {
    const store = createMemoryStore({ maxDocuments: 2, newId: counter() });
    await store.add(handmade('A', 'a'));
    await store.add(handmade('B', 'b'));

    await expect(store.add(handmade('C', 'c'))).rejects.toBeInstanceOf(DocumentLimitError);
    expect(await store.list()).toHaveLength(2);

    await store.remove('doc-1');
    await expect(store.add(handmade('C', 'c'))).resolves.toMatchObject({ title: 'C' });
  });

  it('gives different ids to different documents by default', async () => {
    const store = createMemoryStore();

    const a = await store.add(handmade('A', 'a'));
    const b = await store.add(handmade('B', 'b'));

    expect(a.id).not.toBe(b.id);
  });
});

describe('createMemoryStore: searching by meaning', () => {
  async function filled() {
    const store = createMemoryStore({ newId: counter() });
    await store.add(
      handmade('Pets', 'Cats sleep on the sofa all day.', 'Dogs chase balls in the park.'),
    );
    await store.add(handmade('News', 'The stock market fell sharply today.'));
    return store;
  }

  const ask = (store: Awaited<ReturnType<typeof filled>>, query: string, limit = 3) =>
    store.search(fakeEmbedOne(query), limit);

  it('puts the chunk that matches best first, and says which document it is from', async () => {
    const store = await filled();

    const hits = await ask(store, 'where do cats sleep');

    expect(hits[0]).toMatchObject({
      documentId: 'doc-1',
      documentTitle: 'Pets',
      chunk: { index: 0, text: 'Cats sleep on the sofa all day.' },
    });
  });

  it('finds chunks in any document', async () => {
    const store = await filled();

    const hits = await ask(store, 'did the stock market fall');

    expect(hits[0].documentTitle).toBe('News');
  });

  it('orders results from closest to furthest, with scores that go down', async () => {
    const store = await filled();

    const hits = await ask(store, 'cats and dogs sleep');

    const scores = hits.map((hit) => hit.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(scores[0]).toBeGreaterThan(0);
  });

  it('gives at most as many results as asked for', async () => {
    const store = await filled();

    expect(await ask(store, 'cats', 1)).toHaveLength(1);
    expect(await ask(store, 'cats', 2)).toHaveLength(2);
    expect(await ask(store, 'cats', 50)).toHaveLength(3); // there are only three chunks
  });

  it('gives nothing when there are no documents', async () => {
    expect(await createMemoryStore().search(fakeEmbedOne('anything'), 4)).toEqual([]);
  });

  it('no longer finds chunks of a document that was removed', async () => {
    const store = await filled();
    await store.remove('doc-1');

    const hits = await ask(store, 'cats sleep');

    expect(hits.map((hit) => hit.documentTitle)).toEqual(['News']);
  });

  it('keeps the order the chunks were added in when scores are equal', async () => {
    const store = createMemoryStore({ newId: counter() });
    await store.add(handmade('Same', 'alpha beta', 'alpha beta'));

    const hits = await store.search(fakeEmbedOne('alpha beta'), 2);

    expect(hits.map((hit) => hit.chunk.index)).toEqual([0, 1]);
  });

  it('does not put vectors in the results', async () => {
    const store = await filled();

    const [hit] = await ask(store, 'cats');

    expect(JSON.stringify(hit)).not.toContain('embedding');
  });

  it('works with documents made by the real ingest step', async () => {
    const store = createMemoryStore();
    const ready = await ingestDocument(
      { title: 'Notes', text: 'Cats sleep a lot.\n\nStocks fell today.' },
      fakeEmbed,
      { maxChars: 20, overlap: 0 },
    );
    await store.add(ready);

    const [best] = await store.search(fakeEmbedOne('cats sleep'), 1);

    expect(best.chunk.text).toContain('Cats');
  });
});
