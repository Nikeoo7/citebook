import { describe, expect, it, vi } from 'vitest';
import { OllamaError, chatOnce, checkOllama } from '../src/llm/ollama';

/** A pretend fetch that answers with the given JSON. */
function fakeFetch(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return vi.fn(async () => ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  })) as unknown as typeof fetch;
}

/** A pretend fetch that fails the way fetch does when it cannot connect, or times out. */
function brokenFetch(error: unknown) {
  return vi.fn(async () => {
    throw error;
  }) as unknown as typeof fetch;
}

const question = [{ role: 'user' as const, content: 'Say hi' }];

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
    const status = await checkOllama(
      'http://ollama.test',
      brokenFetch(new TypeError('fetch failed')),
    );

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

describe('chatOnce', () => {
  it('sends the conversation without streaming and returns the text, tokens and time', async () => {
    const fetchFn = fakeFetch({
      message: { role: 'assistant', content: '  Hello!  ' },
      eval_count: 4,
      total_duration: 2_000_000_000,
    });

    const result = await chatOnce(
      'http://ollama.test',
      { model: 'qwen2.5:0.5b', messages: question, temperature: 0.2, maxTokens: 50 },
      fetchFn,
    );

    expect(result).toEqual({ text: 'Hello!', tokens: 4, seconds: 2, model: 'qwen2.5:0.5b' });
    const [url, init] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://ollama.test/api/chat');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'qwen2.5:0.5b',
      messages: question,
      stream: false,
      options: { temperature: 0.2, num_predict: 50 },
    });
  });

  it('leaves the options out when none are given, so Ollama uses its defaults', async () => {
    const fetchFn = fakeFetch({ message: { content: 'ok' } });

    await chatOnce('http://ollama.test', { model: 'm', messages: question }, fetchFn);

    const init = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body)).options).toEqual({});
  });

  it('copes with an answer that has no text', async () => {
    const result = await chatOnce(
      'http://ollama.test',
      { model: 'm', messages: question },
      fakeFetch({}),
    );

    expect(result).toEqual({ text: '', tokens: 0, seconds: 0, model: 'm' });
  });

  it('says "model-missing" when Ollama does not have the model', async () => {
    const fetchFn = fakeFetch({ error: 'model not found' }, { ok: false, status: 404 });

    await expect(
      chatOnce('http://ollama.test', { model: 'nope', messages: question }, fetchFn),
    ).rejects.toMatchObject({ name: 'OllamaError', kind: 'model-missing' });
  });

  it('says "failed" when Ollama answers with another error', async () => {
    const fetchFn = fakeFetch({}, { ok: false, status: 500 });

    await expect(
      chatOnce('http://ollama.test', { model: 'm', messages: question }, fetchFn),
    ).rejects.toMatchObject({ kind: 'failed' });
  });

  it('says "not-running" when Ollama cannot be reached', async () => {
    const fetchFn = brokenFetch(new TypeError('fetch failed'));

    const error = await chatOnce(
      'http://ollama.test',
      { model: 'm', messages: question },
      fetchFn,
    ).catch((e) => e);

    expect(error).toBeInstanceOf(OllamaError);
    expect(error.kind).toBe('not-running');
  });

  it('says "failed" (not "not-running") when Ollama is there but too slow', async () => {
    const fetchFn = brokenFetch(new DOMException('The operation timed out', 'TimeoutError'));

    await expect(
      chatOnce('http://ollama.test', { model: 'm', messages: question }, fetchFn),
    ).rejects.toMatchObject({ kind: 'failed' });
  });
});
