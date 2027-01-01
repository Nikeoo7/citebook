import type { ChatStreamEvent } from '@citebook/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ingestDocument } from '../src/documents/ingest';
import { createMemoryStore } from '../src/documents/store';
import { OllamaError, type ToolChatFn } from '../src/llm/ollama';
import { answers, asks, scripted } from './helpers/agent';
import { fakeEmbed } from './helpers/fake-embed';
import { eventsOf, waitUntil, withServer } from './helpers/http';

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
  return fetch(`${base}/api/agent/stream`, {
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

describe('POST /api/agent/stream', () => {
  it('streams the tool the model used, the sources it found, and the answer', async () => {
    const agentChat = scripted(
      asks({ name: 'search_documents', arguments: { query: 'where do cats sleep' } }),
      answers('On the sofa [1].'),
    );
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, agentChat });

    await withServer(app, async (base) => {
      const res = await ask(base, 'Where do cats sleep?');

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/x-ndjson');
      const events = (await eventsOf(res)) as ChatStreamEvent[];
      expect(events.map((e) => e.type)).toEqual(['tool', 'sources', 'token', 'done']);
    });
  });

  it('starts numbering sources at [1] again for each question', async () => {
    const agentChat = vi.fn<ToolChatFn>(async (messages) =>
      messages.some((m) => m.role === 'tool')
        ? answers('Sofa [1].')
        : asks({ name: 'search_documents', arguments: { query: 'where do cats sleep' } }),
    );
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, agentChat });

    await withServer(app, async (base) => {
      for (let i = 0; i < 2; i++) {
        const events = (await eventsOf(await ask(base, 'Cats?'))) as ChatStreamEvent[];
        const sources = events.find((e) => e.type === 'sources');
        expect(sources?.type === 'sources' && sources.sources.map((s) => s.number)).toEqual([1]);
      }
    });
  });

  it.each([
    ['an empty question', ''],
    ['a question that is too long', 'x'.repeat(2001)],
  ])('refuses %s with 400, and never asks the model', async (_name, message) => {
    const agentChat = scripted(answers('x'));
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, agentChat });

    await withServer(app, async (base) => {
      expect((await ask(base, message)).status).toBe(400);
    });
    expect(agentChat).not.toHaveBeenCalled();
  });

  it('answers 503 with the fix when Ollama is not running', async () => {
    const agentChat: ToolChatFn = async () => {
      throw new OllamaError('not-running', 'x');
    };
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, agentChat });

    await withServer(app, async (base) => {
      const res = await ask(base, 'Hi');
      expect(res.status).toBe(503);
      expect((await res.json()).error.message).toContain('ollama serve');
    });
  });

  it('ends with an "error" line when something fails after the first tool ran', async () => {
    let round = 0;
    const agentChat: ToolChatFn = async () => {
      if (round++ === 0) return asks({ name: 'list_documents', arguments: {} });
      throw new OllamaError('failed', 'secret detail');
    };
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, agentChat });

    await withServer(app, async (base) => {
      const events = (await eventsOf(await ask(base, 'Hi'))) as ChatStreamEvent[];

      expect(events.map((e) => e.type)).toEqual(['tool', 'error']);
      expect(JSON.stringify(events)).not.toContain('secret detail');
    });
  });

  it('drops the request to the model when the browser goes away', async () => {
    let signalSeen: AbortSignal | undefined;
    let finished = false;
    const agentChat: ToolChatFn = async (_messages, _tools, signal) => {
      signalSeen = signal;
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      finished = true;
      throw new OllamaError('not-running', 'dropped');
    };
    const app = createApp({ documents: await storeWithPets(), embed: fakeEmbed, agentChat });

    await withServer(app, async (base) => {
      const browser = new AbortController();
      const pending = ask(base, 'Hi', { signal: browser.signal }).catch(() => null);
      await waitUntil(() => signalSeen !== undefined, 'the model to be asked');

      browser.abort();

      await waitUntil(() => finished, 'the server to tell the model to stop');
      await pending;
      expect(signalSeen?.aborted).toBe(true);
    });
  });
});
