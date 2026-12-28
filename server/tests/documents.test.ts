import { MAX_DOCUMENT_CHARS, MAX_DOCUMENTS, MAX_TITLE_LENGTH } from '@citebook/shared';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { createMemoryStore, type DocumentStore } from '../src/documents/store';
import { OllamaError, type EmbedFn } from '../src/llm/ollama';
import { fakeEmbed } from './helpers/fake-embed';

interface SetupOptions {
  store?: DocumentStore;
  embed?: EmbedFn;
  chunk?: { maxChars: number; overlap: number };
}

function setup({ store = createMemoryStore(), embed = fakeEmbed, chunk }: SetupOptions = {}) {
  return { store, app: createApp({ documents: store, embed, chunk }) };
}

const small = { maxChars: 100, overlap: 10 };

const longText = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} says something short.`).join(
  '\n\n',
);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/documents', () => {
  it('adds a document and says how many chunks it became', async () => {
    const { app } = setup({ chunk: small });

    const res = await request(app).post('/api/documents').send({ title: 'Notes', text: longText });

    expect(res.status).toBe(201);
    expect(res.body.document).toMatchObject({
      title: 'Notes',
      chars: longText.length,
    });
    expect(res.body.document.chunkCount).toBeGreaterThan(3);
    expect(typeof res.body.document.id).toBe('string');
    expect(new Date(res.body.document.createdAt).toString()).not.toBe('Invalid Date');
    expect(res.body.document.text).toBeUndefined(); // the text itself is not sent back
  });

  it('embeds every chunk, in one request to the model', async () => {
    const embed = vi.fn(fakeEmbed);
    const { app } = setup({ embed, chunk: small });

    const res = await request(app).post('/api/documents').send({ title: 'Notes', text: longText });

    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0][0]).toHaveLength(res.body.document.chunkCount);
  });

  it.each([
    ['no title', { text: 'hello' }, /Give the document a title/],
    ['a blank title', { title: '   ', text: 'hello' }, /Give the document a title/],
    [
      'a title that is too long',
      { title: 'x'.repeat(MAX_TITLE_LENGTH + 1), text: 'hello' },
      /title under 120/,
    ],
    ['no text', { title: 'Notes' }, /Add some text first/],
    ['blank text', { title: 'Notes', text: ' \n\t ' }, /Add some text/],
    [
      'text that is too long',
      { title: 'Notes', text: 'x'.repeat(MAX_DOCUMENT_CHARS + 1) },
      /under 100,000/,
    ],
    ['text that is not a string', { title: 'Notes', text: 42 }, /Add some text first/],
  ])('refuses %s with 400, and adds nothing', async (_name, body, pattern) => {
    const embed = vi.fn(fakeEmbed);
    const { app, store } = setup({ embed });

    const res = await request(app).post('/api/documents').send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(pattern);
    expect(await store.list()).toEqual([]);
    expect(embed).not.toHaveBeenCalled(); // no time wasted on a document we refuse
  });

  it('accepts text of exactly the longest allowed length', async () => {
    const { app } = setup();

    const res = await request(app)
      .post('/api/documents')
      .send({ title: 'Big', text: 'word '.repeat(MAX_DOCUMENT_CHARS / 5) });

    expect(res.status).toBe(201);
  });

  it('refuses with 409 when the limit of documents is reached, without embedding anything', async () => {
    const embed = vi.fn(fakeEmbed);
    const { app } = setup({ embed });
    for (let i = 0; i < MAX_DOCUMENTS; i++) {
      await request(app)
        .post('/api/documents')
        .send({ title: `Doc ${i}`, text: 'hello' });
    }
    embed.mockClear();

    const res = await request(app)
      .post('/api/documents')
      .send({ title: 'One more', text: 'hello' });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      `You can keep up to ${MAX_DOCUMENTS} documents. Delete one first.`,
    );
    expect(embed).not.toHaveBeenCalled();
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
  ])('explains it, and adds nothing, when %s', async (_name, error, status, text) => {
    const embed: EmbedFn = async () => {
      throw error;
    };
    const { app, store } = setup({ embed });

    const res = await request(app).post('/api/documents').send({ title: 'Notes', text: 'hello' });

    expect(res.status).toBe(status);
    expect(res.body.error.message).toContain(text);
    expect(JSON.stringify(res.body)).not.toContain('secret detail');
    expect(await store.list()).toEqual([]); // nothing half-added
  });

  it('answers 400 for JSON that is broken, and 413 for a body that is far too big', async () => {
    const { app } = setup();

    const broken = await request(app)
      .post('/api/documents')
      .set('Content-Type', 'application/json')
      .send('{"title": "Notes", "text": ');
    const huge = await request(app)
      .post('/api/documents')
      .send({ title: 'Notes', text: 'x'.repeat(1_200_000) });

    expect(broken.status).toBe(400);
    expect(broken.body.error.message).toMatch(/valid JSON/);
    expect(huge.status).toBe(413);
    expect(huge.body.error.message).toMatch(/too big/);
  });

  it('answers 500 without details when the store breaks', async () => {
    const store: DocumentStore = {
      ...createMemoryStore(),
      add: async () => {
        throw new Error('disk on fire');
      },
    };
    const { app } = setup({ store });

    const res = await request(app).post('/api/documents').send({ title: 'Notes', text: 'hello' });

    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('disk on fire');
  });
});

describe('GET /api/documents', () => {
  it('starts empty', async () => {
    const { app } = setup();

    const res = await request(app).get('/api/documents');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ documents: [] });
  });

  it('lists the documents in the order they were added, without their text', async () => {
    const { app } = setup();
    await request(app).post('/api/documents').send({ title: 'First', text: 'one' });
    await request(app).post('/api/documents').send({ title: 'Second', text: 'two two' });

    const res = await request(app).get('/api/documents');

    expect(res.body.documents.map((d: { title: string }) => d.title)).toEqual(['First', 'Second']);
    expect(res.body.documents[1]).toMatchObject({ chars: 7, chunkCount: 1 });
    expect(JSON.stringify(res.body)).not.toContain('two two');
  });
});

describe('GET /api/documents/:id', () => {
  it('returns the document with every chunk and where it came from, but no vectors', async () => {
    const { app } = setup({ chunk: small });
    const added = await request(app)
      .post('/api/documents')
      .send({ title: 'Notes', text: longText });

    const res = await request(app).get(`/api/documents/${added.body.document.id}`);

    expect(res.status).toBe(200);
    expect(res.body.document).toEqual(added.body.document);
    expect(res.body.chunks).toHaveLength(added.body.document.chunkCount);
    for (const chunk of res.body.chunks) {
      expect(longText.slice(chunk.start, chunk.end)).toBe(chunk.text);
      expect(chunk.embedding).toBeUndefined();
    }
  });

  it('answers 404 for an id that does not exist', async () => {
    const { app } = setup();

    const res = await request(app).get('/api/documents/nope');

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Document not found');
  });
});

describe('DELETE /api/documents/:id', () => {
  it('removes the document', async () => {
    const { app } = setup();
    const added = await request(app).post('/api/documents').send({ title: 'Notes', text: 'hello' });
    const id = added.body.document.id;

    const res = await request(app).delete(`/api/documents/${id}`);

    expect(res.status).toBe(204);
    expect((await request(app).get(`/api/documents/${id}`)).status).toBe(404);
    expect((await request(app).get('/api/documents')).body.documents).toEqual([]);
  });

  it('answers 404 when there is nothing to remove, including the second time', async () => {
    const { app } = setup();
    const added = await request(app).post('/api/documents').send({ title: 'Notes', text: 'hello' });
    const id = added.body.document.id;
    await request(app).delete(`/api/documents/${id}`);

    expect((await request(app).delete(`/api/documents/${id}`)).status).toBe(404);
  });
});

describe('browser access (CORS)', () => {
  it('lets the web app delete documents: the preflight allows DELETE', async () => {
    const { app } = setup();

    const res = await request(app)
      .options('/api/documents/abc')
      .set('Origin', 'http://localhost:3200')
      .set('Access-Control-Request-Method', 'DELETE');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3200');
    expect(res.headers['access-control-allow-methods']).toContain('DELETE');
  });
});
