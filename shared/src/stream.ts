import type { Source } from './ask.js';

/**
 * A streamed answer is a series of small events, one per line of text ("newline-delimited JSON"):
 *
 *   {"type":"token","text":"A sticky"}
 *   {"type":"token","text":" note is"}
 *   {"type":"done","tokens":9,"seconds":1.5,"model":"qwen2.5:0.5b"}
 *
 * When the model may use tools, a "tool" event is sent each time it does:
 *
 *   {"type":"tool","name":"search_documents","arguments":{"query":"cats"},"result":"Found 2 passages"}
 *
 * An answer built from documents starts with one more event, before the first token:
 *
 *   {"type":"sources","sources":[{"number":1,"documentTitle":"Pets", ...}]}
 */
export type ChatStreamEvent =
  /** The model asked for a tool, and the app ran it. `result` is a short summary for the screen. */
  | { type: 'tool'; name: string; arguments: Record<string, unknown>; result: string }
  /** The passages the answer is built from. Sent once, before the first token. */
  | { type: 'sources'; sources: Source[] }
  /** A new piece of the answer. Add it to the end of what you already have. */
  | { type: 'token'; text: string }
  /** The answer is complete. */
  | { type: 'done'; tokens: number; seconds: number; model: string }
  /** Something went wrong after the answer had already started. */
  | { type: 'error'; message: string };

function isSource(value: unknown): value is Source {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.number === 'number' &&
    typeof v.documentId === 'string' &&
    typeof v.documentTitle === 'string' &&
    typeof v.chunkIndex === 'number' &&
    typeof v.text === 'string' &&
    typeof v.score === 'number'
  );
}

/** One event as one line of text, ready to send. */
export function encodeEvent(event: ChatStreamEvent): string {
  return JSON.stringify(event) + '\n';
}

/** Reads one line back into an event. A line that is not a valid event gives null (it is ignored). */
export function parseEventLine(line: string): ChatStreamEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;

  if (v.type === 'sources' && Array.isArray(v.sources) && v.sources.every(isSource)) {
    return { type: 'sources', sources: v.sources };
  }
  if (
    v.type === 'tool' &&
    typeof v.name === 'string' &&
    typeof v.result === 'string' &&
    typeof v.arguments === 'object' &&
    v.arguments !== null &&
    !Array.isArray(v.arguments)
  ) {
    return {
      type: 'tool',
      name: v.name,
      arguments: v.arguments as Record<string, unknown>,
      result: v.result,
    };
  }
  if (v.type === 'token' && typeof v.text === 'string') {
    return { type: 'token', text: v.text };
  }
  if (
    v.type === 'done' &&
    typeof v.tokens === 'number' &&
    typeof v.seconds === 'number' &&
    typeof v.model === 'string'
  ) {
    return { type: 'done', tokens: v.tokens, seconds: v.seconds, model: v.model };
  }
  if (v.type === 'error' && typeof v.message === 'string') {
    return { type: 'error', message: v.message };
  }
  return null;
}

/**
 * Network data arrives in chunks that can cut a line in half ("{"type":"to" ... "ken"}").
 * The splitter holds the unfinished part back until the rest arrives, and only hands out complete lines.
 */
export function createLineSplitter() {
  let rest = '';
  return {
    /** Add a chunk. Returns the lines that are now complete. */
    push(chunk: string): string[] {
      rest += chunk;
      const parts = rest.split('\n');
      rest = parts.pop() ?? ''; // the last part has no line break yet: keep it for later
      return parts.map((part) => part.replace(/\r$/, '')).filter((part) => part.trim() !== '');
    },
    /** The stream ended. Returns the last line if it was never followed by a line break. */
    flush(): string[] {
      const last = rest.trim();
      rest = '';
      return last === '' ? [] : [last];
    },
  };
}
