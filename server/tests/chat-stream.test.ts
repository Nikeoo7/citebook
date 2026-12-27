import type { AddressInfo } from 'node:net';
import { MAX_MESSAGE_LENGTH, parseEventLine, type ChatStreamEvent } from '@citebook/shared';
import type { Express } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { OllamaError } from '../src/llm/ollama';
import { SYSTEM_PROMPT } from '../src/llm/prompts';
import type { ChatStreamFn } from '../src/routes/chat';

const done: ChatStreamEvent = { type: 'done', tokens: 3, seconds: 1.5, model: 'qwen2.5:0.5b' };

/** A pretend model that "writes" these events. */
function writes(...events: ChatStreamEvent[]): ChatStreamFn {
  return async function* () {
    for (const event of events) yield event;
  };
}

/** A pretend model that fails before it writes anything. */
function failsAtOnce(error: Error): ChatStreamFn {
  return () => ({
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        throw error;
      },
    }),
  });
}

/** Runs the app on a real port for the duration of a test, so the browser's side can be played too. */
async function withServer<T>(app: Express, run: (base: string) => Promise<T>): Promise<T> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    return await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

function ask(base: string, message: string, init: RequestInit = {}) {
  return fetch(`${base}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
    ...init,
  });
}

async function eventsOf(res: Response) {
  const lines = (await res.text()).split('\n').filter((line) => line !== '');
  return lines.map((line) => parseEventLine(line));
}

async function waitUntil(condition: () => boolean, what: string) {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// The route logs Ollama problems on purpose. Keep the test output quiet.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/chat/stream', () => {
  it('sends the answer as one JSON line per piece, ending with a done line', async () => {
    const stream = writes(
      { type: 'token', text: 'A sticky' },
      { type: 'token', text: ' note' },
      done,
    );

    await withServer(createApp({ stream }), async (base) => {
      const res = await ask(base, 'What is a sticky note?');

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/x-ndjson');
      expect(res.headers.get('cache-control')).toContain('no-cache');
      expect(await eventsOf(res)).toEqual([
        { type: 'token', text: 'A sticky' },
        { type: 'token', text: ' note' },
        done,
      ]);
    });
  });

  it('sends the standing instructions first, then the trimmed question', async () => {
    const stream = vi.fn(writes(done));

    await withServer(createApp({ stream }), async (base) => {
      await (await ask(base, '  What is a sticky note? ')).text();
    });

    expect(stream.mock.calls[0][0]).toEqual([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: 'What is a sticky note?' },
    ]);
    expect(stream.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['an empty question', '', /Type a question/],
    ['a question that is too long', 'x'.repeat(MAX_MESSAGE_LENGTH + 1), /under 2000/],
  ])('refuses %s with 400, and never calls the model', async (_name, message, pattern) => {
    const stream = vi.fn(writes(done));

    await withServer(createApp({ stream }), async (base) => {
      const res = await ask(base, message);

      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toMatch(pattern);
    });
    expect(stream).not.toHaveBeenCalled();
  });

  it.each([
    ['Ollama is not running', new OllamaError('not-running', 'x'), 503, 'ollama serve'],
    [
      'the model is missing',
      new OllamaError('model-missing', 'x'),
      503,
      'ollama pull qwen2.5:0.5b',
    ],
    [
      'the model fails at once',
      new OllamaError('failed', 'secret detail'),
      502,
      'could not answer',
    ],
  ])(
    'answers with a normal error status when %s before anything is written',
    async (_n, error, status, text) => {
      const stream = failsAtOnce(error);

      await withServer(createApp({ stream }), async (base) => {
        const res = await ask(base, 'Hi');

        expect(res.status).toBe(status);
        expect(res.headers.get('content-type')).toContain('application/json');
        const message = (await res.json()).error.message as string;
        expect(message).toContain(text);
        expect(message).not.toContain('secret detail');
      });
    },
  );

  it('answers 500 for an unexpected bug before anything is written', async () => {
    const stream = failsAtOnce(new Error('a real bug'));

    await withServer(createApp({ stream }), async (base) => {
      const res = await ask(base, 'Hi');

      expect(res.status).toBe(500);
      expect(await res.text()).not.toContain('a real bug');
    });
  });

  it('ends with an "error" line when the model fails after the answer has started', async () => {
    const stream: ChatStreamFn = async function* () {
      yield { type: 'token', text: 'Hel' };
      throw new OllamaError('failed', 'secret detail');
    };

    await withServer(createApp({ stream }), async (base) => {
      const res = await ask(base, 'Hi');

      expect(res.status).toBe(200); // the status was already sent
      const events = await eventsOf(res);
      expect(events[0]).toEqual({ type: 'token', text: 'Hel' });
      expect(events[1]).toMatchObject({ type: 'error' });
      expect(JSON.stringify(events)).not.toContain('secret detail');
    });
  });

  it('ends with a plain "error" line for an unexpected bug after the answer has started', async () => {
    const stream: ChatStreamFn = async function* () {
      yield { type: 'token', text: 'Hel' };
      throw new Error('a real bug');
    };

    await withServer(createApp({ stream }), async (base) => {
      const events = await eventsOf(await ask(base, 'Hi'));

      expect(events[1]).toEqual({ type: 'error', message: 'Something went wrong.' });
    });
  });

  it('tells the model to stop when the browser goes away in the middle of an answer', async () => {
    let signalSeen: AbortSignal | undefined;
    let modelStopped = false;
    const stream: ChatStreamFn = async function* (_messages, signal) {
      signalSeen = signal;
      yield { type: 'token', text: 'Hel' };
      // A model that keeps writing until it is told to stop.
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      modelStopped = true;
    };

    await withServer(createApp({ stream }), async (base) => {
      const browser = new AbortController();
      const res = await ask(base, 'Hi', { signal: browser.signal });
      const reader = res.body!.getReader();
      await reader.read(); // the first piece arrives...
      expect(signalSeen?.aborted).toBe(false);

      browser.abort(); // ...then the person presses Stop

      await waitUntil(() => modelStopped, 'the server to tell the model to stop');
      expect(signalSeen?.aborted).toBe(true);
    });
  });

  it('does not tell the model to stop when the answer finished normally', async () => {
    let signalSeen: AbortSignal | undefined;
    const stream: ChatStreamFn = async function* (_messages, signal) {
      signalSeen = signal;
      yield done;
    };

    await withServer(createApp({ stream }), async (base) => {
      await (await ask(base, 'Hi')).text();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(signalSeen?.aborted).toBe(false);
    });
  });
});
