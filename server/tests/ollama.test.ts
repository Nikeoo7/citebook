import { describe, expect, it, vi } from 'vitest';
import { checkOllama, generateOnce } from '../src/llm/ollama';

/** A pretend fetch that answers with the given JSON. */
function fakeFetch(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return vi.fn(async () => ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  })) as unknown as typeof fetch;
}

describe('checkOllama', () => {
  it('reports the installed models and nothing missing when both are there', async () => {
    const fetchFn = fakeFetch({
      models: [{ name: 'qwen2.5:0.5b' }, { name: 'all-minilm:latest' }],
    });

    const status = await checkOllama('http://ollama.test', fetchFn);

    expect(status).toEqual({
      running: true,
      installed: ['qwen2.5:0.5b', 'all-minilm:latest'],
      missing: [],
    });
    expect(String((fetchFn as ReturnType<typeof vi.fn>).mock.calls[0][0])).toBe(
      'http://ollama.test/api/tags',
    );
  });

  it('lists the models that still need to be downloaded', async () => {
    const status = await checkOllama(
      'http://ollama.test',
      fakeFetch({ models: [{ name: 'all-minilm:latest' }] }),
    );

    expect(status.running).toBe(true);
    expect(status.missing).toEqual(['qwen2.5:0.5b']);
  });

  it('says "not running" (and does not throw) when Ollama cannot be reached', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    const status = await checkOllama('http://ollama.test', fetchFn);

    expect(status.running).toBe(false);
    expect(status.missing).toEqual(['qwen2.5:0.5b', 'all-minilm']);
  });

  it('says "not running" when Ollama answers with an error', async () => {
    const status = await checkOllama(
      'http://ollama.test',
      fakeFetch({}, { ok: false, status: 500 }),
    );

    expect(status.running).toBe(false);
  });
});

describe('generateOnce', () => {
  it('sends the prompt without streaming and returns the text, tokens and time', async () => {
    const fetchFn = fakeFetch({
      response: '  Hello!  ',
      eval_count: 4,
      total_duration: 2_000_000_000,
    });

    const result = await generateOnce('http://ollama.test', 'qwen2.5:0.5b', 'Say hi', fetchFn);

    expect(result).toEqual({ text: 'Hello!', tokens: 4, seconds: 2 });
    const [url, init] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://ollama.test/api/generate');
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'qwen2.5:0.5b',
      prompt: 'Say hi',
      stream: false,
    });
  });

  it('throws a clear error when Ollama refuses', async () => {
    const fetchFn = fakeFetch({ error: 'model not found' }, { ok: false, status: 404 });

    await expect(generateOnce('http://ollama.test', 'nope', 'hi', fetchFn)).rejects.toThrow(
      /Ollama answered 404/,
    );
  });
});
