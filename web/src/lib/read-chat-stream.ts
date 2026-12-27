import { createLineSplitter, parseEventLine, type ChatStreamEvent } from '@citebook/shared';

/**
 * Reads the server's streamed answer and hands out one event at a time, as soon as it arrives.
 * Use it with `for await`. Network chunks can cut a line in half, so the line splitter
 * waits until each line is complete before it is read.
 */
export async function* readChatStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const splitter = createLineSplitter();

  try {
    while (true) {
      const chunk = await reader.read();
      const lines = chunk.done
        ? splitter.flush()
        : splitter.push(decoder.decode(chunk.value, { stream: true }));
      for (const line of lines) {
        const event = parseEventLine(line);
        if (event) yield event; // a line we do not understand is skipped
      }
      if (chunk.done) return;
    }
  } finally {
    reader.cancel().catch(() => {}); // hang up if the caller stops early
  }
}
