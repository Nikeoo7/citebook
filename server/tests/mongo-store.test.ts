import { EMBEDDING_DIMENSIONS } from '@citebook/shared';
import { describe, expect, it } from 'vitest';
import { ingestDocument, type NewDocument } from '../src/documents/ingest';
import {
  atlasScoreToCosine,
  createMongoStore,
  ensureVectorIndex,
  VECTOR_INDEX_NAME,
} from '../src/documents/mongo-store';
import { DocumentLimitError } from '../src/documents/store';
import { cosineSimilarity } from '../src/search/vectors';
import { fakeEmbed, fakeEmbedOne } from './helpers/fake-embed';
import { createFakeMongo } from './helpers/fake-mongo';

function counter() {
  let n = 0;
  return () => `doc-${++n}`;
}
const fixedDate = () => new Date('2026-12-27T10:00:00.000Z');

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

function setup(options: Parameters<typeof createMongoStore>[1] = {}) {
  const fake = createFakeMongo();
  const store = createMongoStore(fake.collections, {
    newId: counter(),
    now: fixedDate,
    ...options,
  });
  return { fake, store };
}

describe('createMongoStore: keeping documents', () => {
  it('saves the document and its chunks (with vectors) in two collections', async () => {
    const { fake, store } = setup();

    const doc = await store.add(handmade('Notes', 'First part.', 'Second part.'));

    expect(doc).toEqual({
      id: 'doc-1',
      title: 'Notes',
      chars: 'First part. Second part.'.length,
      chunkCount: 2,
      createdAt: '2026-12-27T10:00:00.000Z',
    });
    expect(fake.documents).toHaveLength(1);
    expect(fake.chunks).toHaveLength(2);
    expect(fake.chunks[0]).toMatchObject({
      _id: 'doc-1:0',
      documentId: 'doc-1',
      documentTitle: 'Notes',
      index: 0,
      text: 'First part.',
    });
    expect((fake.chunks[0].embedding as number[]).length).toBe(256); // the fake embedder's size
  });

  it('does not save the document text itself, only its size', async () => {
    const { fake, store } = setup();
    await store.add(handmade('Notes', 'Secret words here.'));

    expect(Object.keys(fake.documents[0])).not.toContain('text');
  });

  it('lists documents, oldest first', async () => {
    const { store } = setup();
    let minute = 0;
    const timed = createMongoStore(createFakeMongo().collections, {
      newId: counter(),
      now: () => new Date(Date.UTC(2026, 11, 27, 10, minute++)),
    });
    await timed.add(handmade('First', 'one'));
    await timed.add(handmade('Second', 'two'));

    expect((await timed.list()).map((d) => d.title)).toEqual(['First', 'Second']);
    expect(await store.list()).toEqual([]);
  });

  it('gives a document back with its chunks in order and without vectors', async () => {
    const { store } = setup();
    await store.add(handmade('Notes', 'First part.', 'Second part.'));

    const detail = await store.get('doc-1');

    expect(detail?.document.title).toBe('Notes');
    expect(detail?.chunks.map((c) => c.text)).toEqual(['First part.', 'Second part.']);
    expect(Object.keys(detail?.chunks[0] ?? {}).sort()).toEqual(['end', 'index', 'start', 'text']);
  });

  it('says nothing for an unknown id', async () => {
    const { store } = setup();
    expect(await store.get('nope')).toBeUndefined();
  });

  it('removes the chunks together with the document, and says whether there was one', async () => {
    const { fake, store } = setup();
    await store.add(handmade('First', 'one', 'two'));
    await store.add(handmade('Second', 'three'));

    expect(await store.remove('doc-1')).toBe(true);
    expect(await store.remove('doc-1')).toBe(false);
    expect(fake.documents).toHaveLength(1);
    expect(fake.chunks.map((c) => c.documentId)).toEqual(['doc-2']);
  });

  it('refuses a document over the limit, and saves nothing for it', async () => {
    const { fake, store } = setup({ maxDocuments: 1 });
    await store.add(handmade('A', 'a'));

    await expect(store.add(handmade('B', 'b'))).rejects.toBeInstanceOf(DocumentLimitError);
    expect(fake.documents).toHaveLength(1);
    expect(fake.chunks).toHaveLength(1);
  });

  it('cleans up the document if its chunks cannot be saved', async () => {
    const { fake, store } = setup();
    fake.failNext.chunksInsertMany = new Error('network went away');

    await expect(store.add(handmade('Notes', 'one', 'two'))).rejects.toThrow('network went away');

    expect(fake.documents).toEqual([]);
    expect(fake.chunks).toEqual([]);
  });

  it('can save a document that has no chunks', async () => {
    const { fake, store } = setup();
    const doc = await store.add({ title: 'Empty', text: '', chunks: [] });

    expect(doc.chunkCount).toBe(0);
    expect(fake.chunks).toEqual([]);
  });
});

describe('createMongoStore: searching', () => {
  it('asks Atlas with $vectorSearch as the first stage, on the embedding field and index', async () => {
    const { fake, store } = setup();
    await store.add(handmade('Pets', 'cats sleep on the sofa'));

    await store.search(fakeEmbedOne('where do cats sleep'), 3);

    const [pipeline] = fake.pipelines;
    const search = (pipeline[0] as { $vectorSearch: Record<string, unknown> }).$vectorSearch;
    expect(search).toMatchObject({ index: VECTOR_INDEX_NAME, path: 'embedding', limit: 3 });
    expect(search.numCandidates).toBeGreaterThanOrEqual(100);
    expect((search.queryVector as number[]).length).toBe(256);
  });

  it('never asks for the embedding to come back', async () => {
    const { fake, store } = setup();
    await store.add(handmade('Pets', 'cats'));
    await store.search(fakeEmbedOne('cats'), 1);

    const project = (fake.pipelines[0][1] as { $project: Record<string, unknown> }).$project;
    expect(project.embedding).toBeUndefined();
  });

  it('returns the closest chunk first, with the same score the memory store would give', async () => {
    const { store } = setup();
    await store.add(handmade('Pets', 'cats sleep on the sofa'));
    await store.add(handmade('News', 'the stock market fell sharply today'));

    const hits = await store.search(fakeEmbedOne('cats sleep on the sofa'), 2);

    expect(hits.map((h) => h.documentTitle)).toEqual(['Pets', 'News']);
    expect(hits[0].score).toBeCloseTo(1, 5); // the same words: cosine 1
    // "the" is in both texts, so News is a little close, but far less than Pets.
    expect(hits[1].score).toBeCloseTo(
      cosineSimilarity(
        fakeEmbedOne('cats sleep on the sofa'),
        fakeEmbedOne('the stock market fell sharply today'),
      ),
      5,
    );
    expect(hits[1].score).toBeLessThan(0.5);
    expect(hits[0].chunk).toEqual({ index: 0, text: 'cats sleep on the sofa', start: 0, end: 22 });
    expect(hits[0].documentId).toBe('doc-1');
  });

  it('works with chunks made by the real chunker and embedder', async () => {
    const { store } = setup();
    await store.add(
      await ingestDocument(
        { title: 'Pets', text: 'Cats sleep on the sofa. Dogs chase balls in the park.' },
        fakeEmbed,
        { maxChars: 30, overlap: 0 },
      ),
    );

    const [best] = await store.search(fakeEmbedOne('dogs chase balls'), 1);
    expect(best.chunk.text).toContain('Dogs');
  });
});

describe('atlasScoreToCosine', () => {
  it('turns Atlas scores (0 to 1) back into cosine (-1 to 1)', () => {
    expect(atlasScoreToCosine(1)).toBe(1);
    expect(atlasScoreToCosine(0.5)).toBe(0);
    expect(atlasScoreToCosine(0)).toBe(-1);
    expect(atlasScoreToCosine(0.75)).toBeCloseTo(0.5);
  });

  it('stays inside -1 and 1 even when rounding pushes a score slightly out', () => {
    expect(atlasScoreToCosine(1.0000001)).toBe(1);
    expect(atlasScoreToCosine(-0.0000001)).toBe(-1);
  });
});

describe('createMongoStore: status', () => {
  it('says the index is not ready while it does not exist yet', async () => {
    const { store } = setup({ database: 'citebook' });
    expect(await store.status()).toEqual({
      kind: 'mongodb',
      database: 'citebook',
      indexReady: false,
    });
  });

  it('says the index is not ready while it is still being built', async () => {
    const { fake, store } = setup();
    fake.searchIndexes.push({ name: VECTOR_INDEX_NAME, status: 'BUILDING', queryable: false });
    expect(await store.status()).toMatchObject({ indexReady: false });
  });

  it('says search is ready once the index can be queried', async () => {
    const { fake, store } = setup();
    fake.searchIndexes.push({ name: VECTOR_INDEX_NAME, status: 'READY', queryable: true });
    expect(await store.status()).toMatchObject({ kind: 'mongodb', indexReady: true });
  });

  it('still answers when the database cannot be reached', async () => {
    const { fake, store } = setup();
    fake.failNext.listSearchIndexes = new Error('timed out');
    expect(await store.status()).toMatchObject({ indexReady: false });
  });
});

describe('ensureVectorIndex', () => {
  it('creates the index (384 numbers, cosine) when it does not exist', async () => {
    const fake = createFakeMongo();

    await ensureVectorIndex(fake.collections.chunks);

    expect(fake.createdIndexes).toEqual([
      {
        name: VECTOR_INDEX_NAME,
        type: 'vectorSearch',
        definition: {
          fields: [
            {
              type: 'vector',
              path: 'embedding',
              numDimensions: EMBEDDING_DIMENSIONS,
              similarity: 'cosine',
            },
          ],
        },
      },
    ]);
  });

  it('leaves a matching index alone', async () => {
    const fake = createFakeMongo();
    fake.searchIndexes.push({
      name: VECTOR_INDEX_NAME,
      latestDefinition: {
        fields: [{ path: 'embedding', numDimensions: EMBEDDING_DIMENSIONS, similarity: 'cosine' }],
      },
    });

    await ensureVectorIndex(fake.collections.chunks);

    expect(fake.createdIndexes).toEqual([]);
  });

  it('stops with a clear message when an index of that name has other settings', async () => {
    const fake = createFakeMongo();
    fake.searchIndexes.push({
      name: VECTOR_INDEX_NAME,
      latestDefinition: {
        fields: [{ path: 'embedding', numDimensions: 768, similarity: 'cosine' }],
      },
    });

    await expect(ensureVectorIndex(fake.collections.chunks)).rejects.toThrow(/768/);
    expect(fake.createdIndexes).toEqual([]);
  });
});
