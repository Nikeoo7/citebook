import type { ChatStreamEvent } from '@citebook/shared';
import { describe, expect, it } from 'vitest';
import { readChatStream } from './read-chat-stream';

function bodyOf(chunks: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(body: ReadableStream<Uint8Array>) {
  const events: ChatStreamEvent[] = [];
  for await (const event of readChatStream(body)) events.push(event);
  return events;
}

describe('readChatStream', () => {
  it('reads one event per line', async () => {
    const events = await collect(
      bodyOf([
        '{"type":"token","text":"Hi"}\n',
        '{"type":"done","tokens":1,"seconds":0.5,"model":"m"}\n',
      ]),
    );

    expect(events).toEqual([
      { type: 'token', text: 'Hi' },
      { type: 'done', tokens: 1, seconds: 0.5, model: 'm' },
    ]);
  });

  it('puts a line back together when it arrives in pieces', async () => {
    const events = await collect(bodyOf(['{"type":"tok', 'en","text":"Hi"}', '\n']));

    expect(events).toEqual([{ type: 'token', text: 'Hi' }]);
  });

  it('skips lines it does not understand', async () => {
    const events = await collect(bodyOf(['nonsense\n{"type":"token","text":"Hi"}\n{"x":1}\n']));

    expect(events).toEqual([{ type: 'token', text: 'Hi' }]);
  });

  it('reads a last line that has no line break after it', async () => {
    const events = await collect(bodyOf(['{"type":"token","text":"Hi"}']));

    expect(events).toEqual([{ type: 'token', text: 'Hi' }]);
  });

  it('keeps a multi-byte character whole when its bytes are split', async () => {
    const bytes = new TextEncoder().encode('{"type":"token","text":"日本"}\n');
    const cut = bytes.indexOf(0xe6) + 1;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });

    expect(await collect(body)).toEqual([{ type: 'token', text: '日本' }]);
  });
});
