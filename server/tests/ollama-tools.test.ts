import { describe, expect, it, vi } from 'vitest';
import { OllamaError, chatWithTools } from '../src/llm/ollama';
import { TOOL_DEFINITIONS } from '../src/agent/tools';

function fakeFetch(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return vi.fn(async () => ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  })) as unknown as typeof fetch;
}

const messages = [{ role: 'user' as const, content: 'hi' }];

describe('chatWithTools', () => {
  it('sends the messages and the tools, and asks for one whole answer', async () => {
    const fetchFn = fakeFetch({ message: { content: 'Hello' } });

    await chatWithTools(
      'http://ollama.test',
      { model: 'm', messages, tools: TOOL_DEFINITIONS, temperature: 0.2, maxTokens: 300 },
      fetchFn,
    );

    const [url, init] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toBe('http://ollama.test/api/chat');
    expect(JSON.parse(init.body)).toEqual({
      model: 'm',
      messages,
      stream: false,
      tools: TOOL_DEFINITIONS,
      options: { temperature: 0.2, num_predict: 300 },
    });
  });

  it('leaves "tools" out when there are none', async () => {
    const fetchFn = fakeFetch({ message: { content: 'Hello' } });

    await chatWithTools('http://ollama.test', { model: 'm', messages, tools: [] }, fetchFn);

    const [, init] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(JSON.parse(init.body)).not.toHaveProperty('tools');
  });

  it('reads a plain answer', async () => {
    const result = await chatWithTools(
      'http://ollama.test',
      { model: 'm', messages },
      fakeFetch({
        message: { content: '  Hello  ' },
        eval_count: 7,
        total_duration: 2_000_000_000,
      }),
    );

    expect(result).toEqual({ text: 'Hello', toolCalls: [], tokens: 7, seconds: 2, model: 'm' });
  });

  it('reads the tools the model asked for', async () => {
    const result = await chatWithTools(
      'http://ollama.test',
      { model: 'm', messages },
      fakeFetch({
        message: {
          content: '',
          tool_calls: [{ function: { name: 'search_documents', arguments: { query: 'cats' } } }],
        },
      }),
    );

    expect(result.toolCalls).toEqual([{ name: 'search_documents', arguments: { query: 'cats' } }]);
  });

  it('reads arguments that arrive as text holding JSON', async () => {
    const result = await chatWithTools(
      'http://ollama.test',
      { model: 'm', messages },
      fakeFetch({
        message: {
          tool_calls: [{ function: { name: 'search_documents', arguments: '{"query":"cats"}' } }],
        },
      }),
    );

    expect(result.toolCalls[0].arguments).toEqual({ query: 'cats' });
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['a list', ['a']],
    ['nothing', undefined],
  ])('uses empty arguments for %s', async (_name, args) => {
    const result = await chatWithTools(
      'http://ollama.test',
      { model: 'm', messages },
      fakeFetch({
        message: { tool_calls: [{ function: { name: 'list_documents', arguments: args } }] },
      }),
    );

    expect(result.toolCalls).toEqual([{ name: 'list_documents', arguments: {} }]);
  });

  it('skips tool requests it cannot use', async () => {
    const result = await chatWithTools(
      'http://ollama.test',
      { model: 'm', messages },
      fakeFetch({
        message: { tool_calls: [null, {}, { function: {} }, { function: { name: '' } }, 'x'] },
      }),
    );

    expect(result.toolCalls).toEqual([]);
  });

  it('says the model is missing on a 404, naming it', async () => {
    const error = await chatWithTools(
      'http://ollama.test',
      { model: 'qwen2.5:0.5b', messages },
      fakeFetch({}, { ok: false, status: 404 }),
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(OllamaError);
    expect(error).toMatchObject({ kind: 'model-missing', model: 'qwen2.5:0.5b' });
  });

  it('says Ollama is not running when it cannot be reached', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    await expect(
      chatWithTools('http://ollama.test', { model: 'm', messages }, fetchFn),
    ).rejects.toMatchObject({ kind: 'not-running' });
  });
});
