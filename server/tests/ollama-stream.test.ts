import type { ChatStreamEvent } from '@citebook/shared';
import { describe, expect, it, vi } from 'vitest';
import { OllamaError, chatStream } from '../src/llm/ollama';

const question = [{ role: 'user' as const, content: 'Say hi' }];
const options = { model: 'qwen2.5:0.5b', messages: question };

/** What Ollama sends for each piece, and at the end. */
const piece = (text: string) =>
  JSON.stringify({ message: { role: 'assistant', content: text }, done: false }) + '\n';
const finish = JSON.stringify({ done: true, eval_count: 3, total_duration: 2_000_000_000 }) + '\n';

/** A pretend answer made of chunks, delivered the way the network would. */
function streamResponse(chunks: string[], init: ResponseInit = {}) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, init);
}

function fakeFetch(response: Response) {
  return vi.fn(async () => response) as unknown as typeof fetch;
}

async function collect(generator: AsyncGenerator<ChatStreamEvent>) {
  const events: ChatStreamEvent[] = [];
  for await (const event of generator) events.push(event);
  return events;
}

describe('chatStream', () => {
  it('turns each piece into a token event, then a done event with the numbers', async () => {
    const fetchFn = fakeFetch(streamResponse([piece('A sticky'), piece(' note'), finish]));

    const events = await collect(chatStream('http://ollama.test', options, fetchFn));

    expect(events).toEqual([
      { type: 'token', text: 'A sticky' },
      { type: 'token', text: ' note' },
      { type: 'done', tokens: 3, seconds: 2, model: 'qwen2.5:0.5b' },
    ]);
  });

  it('asks Ollama to stream, with the conversation and the settings', async () => {
    const fetchFn = fakeFetch(streamResponse([finish]));

    await collect(
      chatStream('http://ollama.test', { ...options, temperature: 0.2, maxTokens: 50 }, fetchFn),
    );

    const [url, init] = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://ollama.test/api/chat');
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'qwen2.5:0.5b',
      messages: question,
      stream: true,
      options: { temperature: 0.2, num_predict: 50 },
    });
  });

  it('puts a line back together when the network cut it in half', async () => {
    const whole = piece('Hello') + finish;
    const cut = 20; // somewhere in the middle of the first line
    const fetchFn = fakeFetch(streamResponse([whole.slice(0, cut), whole.slice(cut)]));

    const events = await collect(chatStream('http://ollama.test', options, fetchFn));

    expect(events.map((e) => e.type)).toEqual(['token', 'done']);
    expect(events[0]).toEqual({ type: 'token', text: 'Hello' });
  });

  it('keeps a multi-byte character whole when its bytes arrive in different chunks', async () => {
    const bytes = new TextEncoder().encode(piece('日本語') + finish);
    const cut = bytes.indexOf(0xe6) + 1; // in the middle of the first character
    const encoder = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });
    const fetchFn = fakeFetch(new Response(encoder));

    const events = await collect(chatStream('http://ollama.test', options, fetchFn));

    expect(events[0]).toEqual({ type: 'token', text: '日本語' });
  });

  it('skips empty pieces and blank lines', async () => {
    const fetchFn = fakeFetch(streamResponse([piece(''), '\n', piece('Hi'), finish]));

    const events = await collect(chatStream('http://ollama.test', options, fetchFn));

    expect(events.map((e) => e.type)).toEqual(['token', 'done']);
  });

  it('understands a last line that has no line break after it', async () => {
    const fetchFn = fakeFetch(streamResponse([piece('Hi'), finish.trim()]));

    const events = await collect(chatStream('http://ollama.test', options, fetchFn));

    expect(events.at(-1)).toMatchObject({ type: 'done' });
  });

  it('throws when Ollama reports an error in the middle of the stream', async () => {
    const fetchFn = fakeFetch(
      streamResponse([piece('Hi'), JSON.stringify({ error: 'out of memory' }) + '\n']),
    );

    await expect(collect(chatStream('http://ollama.test', options, fetchFn))).rejects.toMatchObject(
      {
        name: 'OllamaError',
        kind: 'failed',
        message: 'out of memory',
      },
    );
  });

  it('throws when the stream ends before Ollama says it is finished', async () => {
    const fetchFn = fakeFetch(streamResponse([piece('Hi')]));

    await expect(collect(chatStream('http://ollama.test', options, fetchFn))).rejects.toMatchObject(
      {
        kind: 'failed',
      },
    );
  });

  it('throws when Ollama sends something that is not JSON', async () => {
    const fetchFn = fakeFetch(streamResponse(['this is not json\n']));

    await expect(
      collect(chatStream('http://ollama.test', options, fetchFn)),
    ).rejects.toBeInstanceOf(OllamaError);
  });

  it.each([
    ['the model is missing', 404, 'model-missing'],
    ['Ollama fails', 500, 'failed'],
  ])('says what is wrong before any piece arrives when %s', async (_name, status, kind) => {
    const fetchFn = fakeFetch(streamResponse([], { status }));

    await expect(collect(chatStream('http://ollama.test', options, fetchFn))).rejects.toMatchObject(
      {
        kind,
      },
    );
  });

  it('says "not-running" when Ollama cannot be reached', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    await expect(collect(chatStream('http://ollama.test', options, fetchFn))).rejects.toMatchObject(
      {
        kind: 'not-running',
      },
    );
  });

  it('ends quietly, with no error, when the person presses Stop in the middle', async () => {
    const controller = new AbortController();
    const encoder = new TextEncoder();
    // An answer that never finishes by itself, and breaks when the request is cancelled (like fetch does).
    const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(encoder.encode(piece('Hel')));
          init?.signal?.addEventListener('abort', () =>
            stream.error(new DOMException('aborted', 'AbortError')),
          );
        },
      });
      return new Response(body);
    }) as unknown as typeof fetch;

    const events: ChatStreamEvent[] = [];
    for await (const event of chatStream(
      'http://ollama.test',
      { ...options, signal: controller.signal },
      fetchFn,
    )) {
      events.push(event);
      controller.abort(); // Stop, right after the first piece
    }

    expect(events).toEqual([{ type: 'token', text: 'Hel' }]);
  });

  it('ends quietly when Stop was pressed before Ollama even answered', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchFn = vi.fn(async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;

    const events = await collect(
      chatStream('http://ollama.test', { ...options, signal: controller.signal }, fetchFn),
    );

    expect(events).toEqual([]);
  });

  it('hangs up on Ollama when the caller stops listening early', async () => {
    const encoder = new TextEncoder();
    const hungUp = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(encoder.encode(piece('Hel') + piece('lo')));
      },
      cancel: hungUp,
    });
    const generator = chatStream('http://ollama.test', options, fakeFetch(new Response(body)));

    await generator.next(); // read the first piece...
    await generator.return(undefined); // ...then walk away

    expect(hungUp).toHaveBeenCalled();
  });
});
