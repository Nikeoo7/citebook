import { describe, expect, it, vi } from 'vitest';
import { OllamaError, embed } from '../src/llm/ollama';

/** A pretend Ollama that answers each request with the vectors it is given, one list per call. */
function fakeFetch(...answers: (Response | Error)[]) {
  const queue = [...answers];
  return vi.fn(async () => {
    const next = queue.shift();
    if (!next) throw new Error('unexpected extra request');
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const vectors = (count: number, size = 3) =>
  json({ embeddings: Array.from({ length: count }, (_, i) => Array(size).fill(i + 1)) });

function sentBody(fetchFn: typeof fetch, call: number) {
  const [, init] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[call] as [string, RequestInit];
  return JSON.parse(String(init.body));
}

describe('embed', () => {
  it('sends the model and the texts, and returns one vector per text, in order', async () => {
    const fetchFn = fakeFetch(vectors(2));

    const result = await embed(
      'http://ollama.test',
      { model: 'all-minilm', input: ['a', 'b'] },
      fetchFn,
    );

    expect(result).toEqual([
      [1, 1, 1],
      [2, 2, 2],
    ]);
    const [url] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0] as [string];
    expect(url).toBe('http://ollama.test/api/embed');
    expect(sentBody(fetchFn, 0)).toEqual({ model: 'all-minilm', input: ['a', 'b'] });
  });

  it('sends the texts in small batches, and keeps the vectors in the right order', async () => {
    const fetchFn = fakeFetch(vectors(2), vectors(2), vectors(1));

    const result = await embed(
      'http://ollama.test',
      { model: 'm', input: ['a', 'b', 'c', 'd', 'e'], batchSize: 2 },
      fetchFn,
    );

    expect(result).toHaveLength(5);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sentBody(fetchFn, 0).input).toEqual(['a', 'b']);
    expect(sentBody(fetchFn, 1).input).toEqual(['c', 'd']);
    expect(sentBody(fetchFn, 2).input).toEqual(['e']);
  });

  it('does not call Ollama at all when there is nothing to embed', async () => {
    const fetchFn = fakeFetch();

    expect(await embed('http://ollama.test', { model: 'm', input: [] }, fetchFn)).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('accepts vectors of the size it expects', async () => {
    const fetchFn = fakeFetch(vectors(1, 4));

    await expect(
      embed('http://ollama.test', { model: 'm', input: ['a'], dimensions: 4 }, fetchFn),
    ).resolves.toHaveLength(1);
  });

  it.each([
    ['vectors of the wrong size', json({ embeddings: [[1, 2, 3]] }), { dimensions: 4 }],
    ['fewer vectors than texts', json({ embeddings: [] }), {}],
    ['no embeddings at all', json({}), {}],
    ['an empty vector', json({ embeddings: [[]] }), {}],
    ['vectors of different sizes', json({ embeddings: [[1, 2], [1]] }), { input: ['a', 'b'] }],
    ['something that is not a number', json({ embeddings: [[1, 'x', 3]] }), {}],
    ['a number that is not finite', json({ embeddings: [[1, null, 3]] }), {}],
  ])('refuses %s', async (_name, answer, extra) => {
    const fetchFn = fakeFetch(answer);

    await expect(
      embed('http://ollama.test', { model: 'm', input: ['a'], ...extra }, fetchFn),
    ).rejects.toMatchObject({ name: 'OllamaError', kind: 'failed' });
  });

  it('says which model is missing, so the fix names the right one', async () => {
    const fetchFn = fakeFetch(new Response('{}', { status: 404 }));

    const error = await embed(
      'http://ollama.test',
      { model: 'all-minilm', input: ['a'] },
      fetchFn,
    ).catch((e) => e);

    expect(error).toBeInstanceOf(OllamaError);
    expect(error).toMatchObject({ kind: 'model-missing', model: 'all-minilm' });
  });

  it('says "failed" when Ollama answers with an error', async () => {
    const fetchFn = fakeFetch(new Response('boom', { status: 500 }));

    await expect(
      embed('http://ollama.test', { model: 'm', input: ['a'] }, fetchFn),
    ).rejects.toMatchObject({ kind: 'failed' });
  });

  it('says "failed" when the answer is not JSON', async () => {
    const fetchFn = fakeFetch(new Response('not json', { status: 200 }));

    await expect(
      embed('http://ollama.test', { model: 'm', input: ['a'] }, fetchFn),
    ).rejects.toMatchObject({ kind: 'failed' });
  });

  it('says "not-running" when Ollama cannot be reached', async () => {
    const fetchFn = fakeFetch(new TypeError('fetch failed'));

    await expect(
      embed('http://ollama.test', { model: 'm', input: ['a'] }, fetchFn),
    ).rejects.toMatchObject({ kind: 'not-running' });
  });

  it('says "failed" when Ollama takes too long', async () => {
    const fetchFn = fakeFetch(new DOMException('too slow', 'TimeoutError') as unknown as Error);

    await expect(
      embed('http://ollama.test', { model: 'm', input: ['a'] }, fetchFn),
    ).rejects.toMatchObject({ kind: 'failed' });
  });

  it('stops at the first batch that fails, and does not ask for the rest', async () => {
    const fetchFn = fakeFetch(vectors(2), new Response('boom', { status: 500 }));

    await expect(
      embed(
        'http://ollama.test',
        { model: 'm', input: ['a', 'b', 'c', 'd', 'e'], batchSize: 2 },
        fetchFn,
      ),
    ).rejects.toMatchObject({ kind: 'failed' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
