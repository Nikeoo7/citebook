import { DEFAULT_SEARCH_LIMIT, MAX_QUERY_LENGTH, MAX_SEARCH_LIMIT } from '@citebook/shared';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { createMemoryStore } from '../src/documents/store';
import { OllamaError, type EmbedFn } from '../src/llm/ollama';
import { fakeEmbed } from './helpers/fake-embed';

async function appWithDocuments(embed: EmbedFn = fakeEmbed) {
  // Small chunks, so the two paragraphs of "Pets" become two chunks (three in all, with "News").
  const app = createApp({
    documents: createMemoryStore(),
    embed,
    chunk: { maxChars: 40, overlap: 0 },
  });
  await request(app).post('/api/documents').send({
    title: 'Pets',
    text: 'Cats sleep on the sofa all day.\n\nDogs chase balls in the park.',
  });
  await request(app)
    .post('/api/documents')
    .send({ title: 'News', text: 'The stock market fell sharply today.' });
  return app;
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/search', () => {
  it('finds the chunk that is closest in meaning, with its document and position', async () => {
    const app = await appWithDocuments();

    const res = await request(app).post('/api/search').send({ query: 'where do cats sleep' });

    expect(res.status).toBe(200);
    expect(res.body.query).toBe('where do cats sleep');
    const best = res.body.hits[0];
    expect(best.documentTitle).toBe('Pets');
    expect(best.chunk.text).toContain('Cats sleep');
    expect(best.chunk.start).toBeTypeOf('number');
    expect(best.score).toBeGreaterThan(res.body.hits[1].score);
    expect(typeof best.documentId).toBe('string');
  });

  it('turns the search text into a vector with the same model that embedded the chunks', async () => {
    const embed = vi.fn(fakeEmbed);
    const app = await appWithDocuments(embed);
    embed.mockClear();

    await request(app).post('/api/search').send({ query: '  where do cats sleep  ' });

    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0][0]).toEqual(['where do cats sleep']); // trimmed, and alone
  });

  it('gives the default number of results, and as many as asked for', async () => {
    const app = await appWithDocuments();

    const byDefault = await request(app).post('/api/search').send({ query: 'cats' });
    const one = await request(app).post('/api/search').send({ query: 'cats', limit: 1 });
    const many = await request(app)
      .post('/api/search')
      .send({ query: 'cats', limit: MAX_SEARCH_LIMIT });

    expect(byDefault.body.hits.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMIT);
    expect(one.body.hits).toHaveLength(1);
    expect(many.body.hits).toHaveLength(3); // there are only three chunks in all
  });

  it('gives an empty list when there are no documents', async () => {
    const app = createApp({ documents: createMemoryStore(), embed: fakeEmbed });

    const res = await request(app).post('/api/search').send({ query: 'anything' });

    expect(res.status).toBe(200);
    expect(res.body.hits).toEqual([]);
  });

  it('never sends vectors to the browser', async () => {
    const app = await appWithDocuments();

    const res = await request(app).post('/api/search').send({ query: 'cats' });

    expect(JSON.stringify(res.body)).not.toContain('embedding');
  });

  it.each([
    ['no search text', {}, /Type something to search for/],
    ['blank search text', { query: '   ' }, /Type something to search for/],
    ['search text that is not a string', { query: 42 }, /Type something to search for/],
    [
      'search text that is too long',
      { query: 'x'.repeat(MAX_QUERY_LENGTH + 1) },
      /under 500 characters/,
    ],
    ['a limit of 0', { query: 'cats', limit: 0 }, /limit must be a whole number from 1 to 10/],
    ['a limit that is too big', { query: 'cats', limit: 11 }, /limit must be/],
    ['a limit with decimals', { query: 'cats', limit: 2.5 }, /limit must be/],
    ['a limit that is not a number', { query: 'cats', limit: 'two' }, /limit must be/],
  ])('refuses %s with 400, and never calls the model', async (_name, body, pattern) => {
    const embed = vi.fn(fakeEmbed);
    const app = createApp({ documents: createMemoryStore(), embed });

    const res = await request(app).post('/api/search').send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(pattern);
    expect(embed).not.toHaveBeenCalled();
  });

  it('accepts a search of exactly the longest allowed length', async () => {
    const app = createApp({ documents: createMemoryStore(), embed: fakeEmbed });

    const res = await request(app)
      .post('/api/search')
      .send({ query: 'x'.repeat(MAX_QUERY_LENGTH) });

    expect(res.status).toBe(200);
  });

  it('answers 400 when there is no body at all', async () => {
    const app = createApp({ documents: createMemoryStore(), embed: fakeEmbed });

    const res = await request(app).post('/api/search');

    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Send JSON/);
  });

  it.each([
    ['Ollama is not running', new OllamaError('not-running', 'x'), 503, 'ollama serve'],
    [
      'the embedding model is missing',
      new OllamaError('model-missing', 'x', 'all-minilm'),
      503,
      'ollama pull all-minilm',
    ],
    [
      'the embedding model fails',
      new OllamaError('failed', 'secret detail'),
      502,
      'could not answer',
    ],
  ])('explains it when %s', async (_name, error, status, text) => {
    const broken = createApp({
      documents: createMemoryStore(),
      embed: async () => {
        throw error;
      },
    });

    const res = await request(broken).post('/api/search').send({ query: 'cats' });

    expect(res.status).toBe(status);
    expect(res.body.error.message).toContain(text);
    expect(JSON.stringify(res.body)).not.toContain('secret detail');
  });

  it('answers 500 without details for an unexpected bug', async () => {
    const app = createApp({
      documents: createMemoryStore(),
      embed: async () => {
        throw new Error('a real bug');
      },
    });

    const res = await request(app).post('/api/search').send({ query: 'cats' });

    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('a real bug');
  });

  it('stops finding a document after it is deleted', async () => {
    const app = await appWithDocuments();
    const list = await request(app).get('/api/documents');
    const news = list.body.documents.find((d: { title: string }) => d.title === 'News');

    await request(app).delete(`/api/documents/${news.id}`);
    const res = await request(app).post('/api/search').send({ query: 'stock market' });

    expect(res.body.hits.map((hit: { documentTitle: string }) => hit.documentTitle)).not.toContain(
      'News',
    );
  });
});
