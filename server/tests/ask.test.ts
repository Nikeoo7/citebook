import { citedNumbers, type ChatMessage, type ChatStreamEvent } from '@citebook/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ingestDocument } from '../src/documents/ingest';
import { createMemoryStore } from '../src/documents/store';
import { OllamaError, type EmbedFn } from '../src/llm/ollama';
import { ASK_SYSTEM_PROMPT, NO_DOCUMENTS_ANSWER, NOT_FOUND_ANSWER } from '../src/rag/prompt';
import type { ChatStreamFn } from '../src/routes/chat';
import { fakeEmbed } from './helpers/fake-embed';
import { eventsOf, waitUntil, withServer } from './helpers/http';

const done: ChatStreamEvent = { type: 'done', tokens: 5, seconds: 1, model: 'qwen2.5:0.5b' };

/** A pretend model that "writes" these events. */
function writes(...events: ChatStreamEvent[]): ChatStreamFn {
  return async function* () {
    for (const event of events) yield event;
  };
}

function failsAtOnce(error: Error): ChatStreamFn {
  return () => ({
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        throw error;
      },
    }),
  });
}

/** A store with one small document: two chunks, one about cats and one about dogs. */
async function storeWithPets() {
  const store = createMemoryStore();
  await store.add(
    await ingestDocument(
      { title: 'Pets', text: 'Cats sleep on the sofa all day. Dogs chase balls in the park.' },
      fakeEmbed,
      { maxChars: 40, overlap: 0 },
    ),
  );
  return store;
}

function ask(base: string, message: string, init: RequestInit = {}) {
  return fetch(`${base}/api/ask/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
    ...init,
  });
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/ask/stream: an answer from the documents', () => {
  it('sends the sources first, then the answer, then done', async () => {
    const stream = writes({ type: 'token', text: 'On the sofa [1].' }, done);
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, stream });

    await withServer(app, async (base) => {
      const res = await ask(base, 'Where do cats sleep?');

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/x-ndjson');
      const events = await eventsOf(res);
      expect(events.map((e) => e?.type)).toEqual(['sources', 'token', 'done']);

      const sources = events[0]?.type === 'sources' ? events[0].sources : [];
      expect(sources).toHaveLength(1); // the dog chunk is not close enough
      expect(sources[0]).toMatchObject({
        number: 1,
        documentTitle: 'Pets',
        chunkIndex: 0,
        text: 'Cats sleep on the sofa all day.',
      });
      expect(sources[0].score).toBeGreaterThan(0.25);
    });
  });

  it('gives the model the numbered passages and the question, and nothing else from the documents', async () => {
    const stream = vi.fn(writes(done));
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, stream });

    await withServer(app, async (base) => {
      await (await ask(base, '  Where do cats sleep? ')).text();
    });

    const messages = stream.mock.calls[0][0] as ChatMessage[];
    expect(messages[0]).toEqual({ role: 'system', content: ASK_SYSTEM_PROMPT });
    expect(messages[1].content).toContain('[1] (from "Pets")\nCats sleep on the sofa all day.');
    expect(messages[1].content).toContain('Question: Where do cats sleep?');
    expect(messages[1].content).not.toContain('Dogs chase balls'); // not close enough, so not sent
    expect(stream.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
  });

  it('gives sources whose numbers match what the answer cites', async () => {
    const app = createApp({
      documents: await storeWithPets(),
      embed: fakeEmbed,
      stream: writes({ type: 'token', text: 'On the sofa [1], maybe [4].' }, done),
    });

    await withServer(app, async (base) => {
      const events = await eventsOf(await ask(base, 'Where do cats sleep?'));
      const sources = events[0]?.type === 'sources' ? events[0].sources : [];
      expect(citedNumbers('On the sofa [1], maybe [4].', sources)).toEqual([1]);
    });
  });
});

describe('POST /api/ask/stream: when there is nothing to answer from', () => {
  it('says so, without asking the model, when no document has been added', async () => {
    const stream = vi.fn(writes(done));
    const app = createApp({ documents: createMemoryStore(), embed: fakeEmbed, stream });

    await withServer(app, async (base) => {
      const events = await eventsOf(await ask(base, 'Where do cats sleep?'));

      expect(events).toEqual([
        { type: 'sources', sources: [] },
        { type: 'token', text: NO_DOCUMENTS_ANSWER },
        { type: 'done', tokens: 0, seconds: 0, model: 'none' },
      ]);
    });
    expect(stream).not.toHaveBeenCalled();
  });

  it('says it could not find it, without asking the model, when nothing is close enough', async () => {
    const stream = vi.fn(writes(done));
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, stream });

    await withServer(app, async (base) => {
      const events = await eventsOf(await ask(base, 'How tall is Mount Everest?'));

      expect(events[0]).toEqual({ type: 'sources', sources: [] });
      expect(events[1]).toEqual({ type: 'token', text: NOT_FOUND_ANSWER });
    });
    expect(stream).not.toHaveBeenCalled();
  });
});

describe('POST /api/ask/stream: problems', () => {
  it.each([
    ['an empty question', '', /Type a question/],
    ['a question that is too long', 'x'.repeat(2001), /under 2000/],
  ])('refuses %s with 400, and does no work', async (_name, message, pattern) => {
    const embed = vi.fn(fakeEmbed);
    const stream = vi.fn(writes(done));
    const app = createApp({ documents: await storeWithPets(), embed, stream });

    await withServer(app, async (base) => {
      const res = await ask(base, message);
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toMatch(pattern);
    });
    expect(embed).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
  });

  it('answers 503 with the fix when the embedding model is missing', async () => {
    const embed: EmbedFn = async () => {
      throw new OllamaError('model-missing', 'x', 'all-minilm');
    };
    const app = createApp({ documents: await storeWithPets(), embed, stream: writes(done) });

    await withServer(app, async (base) => {
      const res = await ask(base, 'Where do cats sleep?');
      expect(res.status).toBe(503);
      expect((await res.json()).error.message).toContain('ollama pull all-minilm');
    });
  });

  it('answers 503 with the fix, and sends no sources, when the chat model is not running', async () => {
    const app = createApp({
      documents: await storeWithPets(),
      embed: fakeEmbed,
      stream: failsAtOnce(new OllamaError('not-running', 'x')),
    });

    await withServer(app, async (base) => {
      const res = await ask(base, 'Where do cats sleep?');
      expect(res.status).toBe(503);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect((await res.json()).error.message).toContain('ollama serve');
    });
  });

  it('ends with an "error" line when the model fails after the answer has started', async () => {
    const stream: ChatStreamFn = async function* () {
      yield { type: 'token', text: 'On the' };
      throw new OllamaError('failed', 'secret detail');
    };
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, stream });

    await withServer(app, async (base) => {
      const events = await eventsOf(await ask(base, 'Where do cats sleep?'));

      expect(events.map((e) => e?.type)).toEqual(['sources', 'token', 'error']);
      expect(JSON.stringify(events)).not.toContain('secret detail');
    });
  });

  it('answers 500 for an unexpected bug while looking for passages', async () => {
    const embed: EmbedFn = async () => {
      throw new Error('a real bug');
    };
    const app = createApp({ documents: await storeWithPets(), embed, stream: writes(done) });

    await withServer(app, async (base) => {
      const res = await ask(base, 'Where do cats sleep?');
      expect(res.status).toBe(500);
      expect(await res.text()).not.toContain('a real bug');
    });
  });

  it('tells the model to stop when the browser goes away in the middle of an answer', async () => {
    let modelStopped = false;
    const stream: ChatStreamFn = async function* (_messages, signal) {
      yield { type: 'token', text: 'On the' };
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      modelStopped = true;
    };
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, stream });

    await withServer(app, async (base) => {
      const browser = new AbortController();
      const res = await ask(base, 'Where do cats sleep?', { signal: browser.signal });
      const reader = res.body!.getReader();
      await reader.read(); // the sources arrive...

      browser.abort(); // ...then the person presses Stop

      await waitUntil(() => modelStopped, 'the server to tell the model to stop');
    });
  });
});
