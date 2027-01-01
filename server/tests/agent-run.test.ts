import type { ChatStreamEvent, Source } from '@citebook/shared';
import { describe, expect, it } from 'vitest';
import { AGENT_SYSTEM_PROMPT, EMPTY_ANSWER, runAgent } from '../src/agent/run';
import { TOOL_DEFINITIONS } from '../src/agent/tools';
import { ingestDocument } from '../src/documents/ingest';
import { createMemoryStore } from '../src/documents/store';
import { OllamaError } from '../src/llm/ollama';
import { answers, asks, scripted } from './helpers/agent';
import { fakeEmbed } from './helpers/fake-embed';

async function setup() {
  const store = createMemoryStore();
  await store.add(
    await ingestDocument(
      { title: 'Pets', text: 'Cats sleep on the sofa all day. Dogs chase balls in the park.' },
      fakeEmbed,
      { maxChars: 40, overlap: 0 },
    ),
  );
  return { store, embed: fakeEmbed, sources: [] as Source[] };
}

async function collect(events: AsyncIterable<ChatStreamEvent>) {
  const all: ChatStreamEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

const search = (query: string) => ({ name: 'search_documents', arguments: { query } });

describe('runAgent', () => {
  it('answers at once when the model does not ask for a tool', async () => {
    const chat = scripted(answers('Hello! Ask me about your documents.'));

    const events = await collect(
      runAgent({
        question: 'hi',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
      }),
    );

    expect(events).toEqual([
      { type: 'token', text: 'Hello! Ask me about your documents.' },
      { type: 'done', tokens: 10, seconds: 0.5, model: 'pretend-model' },
    ]);
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it('sends the instructions, the question and the tools in the first round', async () => {
    const chat = scripted(answers('ok'));

    await collect(
      runAgent({
        question: 'hi',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
      }),
    );

    const [messages, tools] = chat.mock.calls[0];
    expect(messages).toEqual([
      { role: 'system', content: AGENT_SYSTEM_PROMPT },
      { role: 'user', content: 'hi' },
    ]);
    expect(tools).toBe(TOOL_DEFINITIONS);
  });

  it('runs the tool the model asks for, gives the result back, and uses the next step as the answer', async () => {
    const chat = scripted(asks(search('where do cats sleep')), answers('On the sofa [1].'));

    const events = await collect(
      runAgent({
        question: 'Where do cats sleep?',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
      }),
    );

    expect(events.map((e) => e.type)).toEqual(['tool', 'sources', 'token', 'done']);
    expect(events[0]).toEqual({
      type: 'tool',
      name: 'search_documents',
      arguments: { query: 'where do cats sleep' },
      result: 'Found 1 passage',
    });
    expect(events[1]).toMatchObject({ type: 'sources', sources: [{ number: 1 }] });
    expect(events[2]).toEqual({ type: 'token', text: 'On the sofa [1].' });
    // The two rounds add up: 4 + 10 tokens, 0.25 + 0.5 seconds.
    expect(events[3]).toEqual({ type: 'done', tokens: 14, seconds: 0.75, model: 'pretend-model' });
  });

  it('shows the model its own request and the tool result in the second round', async () => {
    const chat = scripted(asks(search('cats')), answers('On the sofa [1].'));

    await collect(
      runAgent({
        question: 'cats?',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
      }),
    );

    const secondRound = chat.mock.calls[1][0];
    expect(secondRound.slice(2)).toEqual([
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ function: { name: 'search_documents', arguments: { query: 'cats' } } }],
      },
      {
        role: 'tool',
        tool_name: 'search_documents',
        content: '[1] (from "Pets")\nCats sleep on the sofa all day.',
      },
    ]);
  });

  it('answers every tool request of one round', async () => {
    const chat = scripted(
      asks({ name: 'list_documents', arguments: {} }, search('cats')),
      answers('Done.'),
    );

    const events = await collect(
      runAgent({
        question: 'x',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
      }),
    );

    expect(events.filter((e) => e.type === 'tool')).toHaveLength(2);
    expect(chat.mock.calls[1][0].filter((m) => m.role === 'tool')).toHaveLength(2);
  });

  it('carries on when the model asks for a tool that does not exist', async () => {
    const chat = scripted(
      asks({ name: 'delete_everything', arguments: {} }),
      answers('I cannot do that.'),
    );

    const events = await collect(
      runAgent({
        question: 'x',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
      }),
    );

    expect(events[0]).toMatchObject({
      type: 'tool',
      name: 'delete_everything',
      result: 'Unknown tool',
    });
    expect(events.at(-1)?.type).toBe('done');
  });

  it('takes the tools away after the last round, so a model that keeps asking must answer', async () => {
    // A model that asks for a tool every single time it is allowed to.
    const chat = scripted(asks(search('cats')));
    chat.mockImplementation(async (_messages, tools) =>
      tools ? asks(search('cats')) : answers('Fine, here is an answer.'),
    );

    const events = await collect(
      runAgent({
        question: 'x',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
        maxRounds: 2,
      }),
    );

    expect(events.filter((e) => e.type === 'tool')).toHaveLength(2);
    expect(chat).toHaveBeenCalledTimes(3);
    expect(chat.mock.calls[2][1]).toBeUndefined(); // the last round had no tools
    expect(events.at(-2)).toEqual({ type: 'token', text: 'Fine, here is an answer.' });
  });

  it('shows a fixed sentence instead of an empty answer', async () => {
    const chat = scripted(answers(''));

    const events = await collect(
      runAgent({
        question: 'x',
        chat,
        context: await setup(),
        signal: new AbortController().signal,
      }),
    );

    expect(events[0]).toEqual({ type: 'token', text: EMPTY_ANSWER });
  });

  it('stops quietly when the person pressed Stop during a model call', async () => {
    const controller = new AbortController();
    const chat = scripted(answers('never seen'));
    chat.mockImplementation(async () => {
      controller.abort();
      throw new OllamaError('not-running', 'the request was dropped');
    });

    const events = await collect(
      runAgent({ question: 'x', chat, context: await setup(), signal: controller.signal }),
    );

    expect(events).toEqual([]);
  });

  it('lets real problems through', async () => {
    const chat = scripted(answers('x'));
    chat.mockRejectedValue(new OllamaError('failed', 'boom'));

    await expect(
      collect(
        runAgent({
          question: 'x',
          chat,
          context: await setup(),
          signal: new AbortController().signal,
        }),
      ),
    ).rejects.toThrow('boom');
  });
});
