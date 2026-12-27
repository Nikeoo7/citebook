import {
  MODELS,
  createLineSplitter,
  findMissingModels,
  type ChatMessage,
  type ChatStreamEvent,
  type OllamaStatus,
} from '@citebook/shared';

/** Ollama is called with plain HTTP. Tests pass in a pretend fetch, so no real Ollama is needed. */
type FetchFn = typeof fetch;

/** How long we wait for a whole answer before giving up. */
const ANSWER_TIMEOUT_MS = 120_000;

/**
 * Looks at Ollama and says whether it is running and which of our models are downloaded.
 * It never throws: "not running" is a normal answer, not an error.
 */
export async function checkOllama(
  baseUrl: string,
  fetchFn: FetchFn = fetch,
): Promise<OllamaStatus> {
  const wanted = Object.values(MODELS);
  const notRunning = { running: false, installed: [], missing: [...wanted] };
  try {
    // GET /api/tags is Ollama's "which models do you have?" question.
    const res = await fetchFn(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return notRunning;
    const body = (await res.json()) as { models?: { name: string }[] };
    const installed = (body.models ?? []).map((model) => model.name);
    return { running: true, installed, missing: findMissingModels(installed, wanted) };
  } catch {
    return notRunning;
  }
}

/** What went wrong when talking to Ollama, in three kinds the app knows how to explain. */
export type OllamaErrorKind = 'not-running' | 'model-missing' | 'failed';

export class OllamaError extends Error {
  constructor(
    readonly kind: OllamaErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'OllamaError';
  }
}

export interface ChatOptions {
  model: string;
  /** The whole conversation so far. The model remembers nothing, so we send it every time. */
  messages: ChatMessage[];
  /**
   * How adventurous the model is. 0 = always pick the most likely next word (steady, repeatable).
   * Higher = it sometimes picks less likely words (more varied, more mistakes).
   */
  temperature?: number;
  /** The most tokens it may write. A safety stop, so a rambling model cannot run for minutes. */
  maxTokens?: number;
  /** Streaming only: when this fires (the person pressed Stop), we stop asking the model. */
  signal?: AbortSignal;
}

export interface ChatResult {
  /** What the model wrote. */
  text: string;
  /** How many tokens (small pieces of words) it wrote. */
  tokens: number;
  /** How long the whole thing took. */
  seconds: number;
  /** Which model wrote it. */
  model: string;
}

/** The request body for Ollama's chat endpoint. */
function requestBody({ model, messages, temperature, maxTokens }: ChatOptions, stream: boolean) {
  return JSON.stringify({
    model,
    messages,
    stream,
    options: { temperature, num_predict: maxTokens },
  });
}

/** Turns a failed fetch into one of our three kinds of error. */
function toOllamaError(error: unknown): OllamaError {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new OllamaError('failed', 'Ollama took too long to answer');
  }
  return new OllamaError('not-running', 'Could not reach Ollama');
}

/** Throws when Ollama's answer is an error. */
function assertOk(res: Response, model: string) {
  // Ollama answers 404 when it does not have the model.
  if (res.status === 404) {
    throw new OllamaError('model-missing', `Ollama does not have the model "${model}"`);
  }
  if (!res.ok) throw new OllamaError('failed', `Ollama answered ${res.status}`);
}

/**
 * Sends a conversation and waits for the whole answer: messages in, one message out.
 * Failures are turned into an OllamaError, so callers can explain them in plain words.
 */
export async function chatOnce(
  baseUrl: string,
  options: ChatOptions,
  fetchFn: FetchFn = fetch,
): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // stream: false = "send everything at once when you are done".
      body: requestBody(options, false),
      // The first answer is slow: the model has to be loaded into memory first.
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
  } catch (error) {
    throw toOllamaError(error);
  }
  assertOk(res, options.model);

  const body = (await res.json()) as {
    message?: { content?: string };
    eval_count?: number;
    total_duration?: number; // nanoseconds
  };
  return {
    text: (body.message?.content ?? '').trim(),
    tokens: body.eval_count ?? 0,
    seconds: (body.total_duration ?? 0) / 1e9,
    model: options.model,
  };
}

/** One line from Ollama's stream: a piece of the answer, the final summary, or an error. */
interface OllamaStreamLine {
  message?: { content?: string };
  done?: boolean;
  error?: string;
  eval_count?: number;
  total_duration?: number; // nanoseconds
}

/**
 * Asks for the answer piece by piece. Ollama sends one line of JSON per piece; this turns each
 * into a ChatStreamEvent as soon as it arrives. Use it with `for await`.
 *
 * If options.signal fires (the person pressed Stop), it quietly ends, and gives the connection
 * back, which makes Ollama stop writing. Other failures throw an OllamaError.
 */
export async function* chatStream(
  baseUrl: string,
  options: ChatOptions,
  fetchFn: FetchFn = fetch,
): AsyncGenerator<ChatStreamEvent> {
  const { signal, model } = options;
  const timeout = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody(options, true),
      signal: combined,
    });
  } catch (error) {
    if (signal?.aborted) return; // the person left or pressed Stop: not an error
    throw toOllamaError(error);
  }
  assertOk(res, model);

  const reader = res.body?.getReader();
  if (!reader) throw new OllamaError('failed', 'Ollama sent no data');

  const decoder = new TextDecoder();
  const splitter = createLineSplitter();

  /** One line in, at most one event out. */
  function toEvent(line: string): ChatStreamEvent | null {
    let parsed: OllamaStreamLine;
    try {
      parsed = JSON.parse(line) as OllamaStreamLine;
    } catch {
      throw new OllamaError('failed', 'Ollama sent something unreadable');
    }
    if (parsed.error) throw new OllamaError('failed', parsed.error);
    if (parsed.done) {
      return {
        type: 'done',
        tokens: parsed.eval_count ?? 0,
        seconds: (parsed.total_duration ?? 0) / 1e9,
        model,
      };
    }
    const text = parsed.message?.content ?? '';
    return text === '' ? null : { type: 'token', text };
  }

  try {
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (signal?.aborted) return;
        throw toOllamaError(error);
      }

      const lines = chunk.done
        ? splitter.flush()
        : splitter.push(decoder.decode(chunk.value, { stream: true }));
      for (const line of lines) {
        const event = toEvent(line);
        if (!event) continue;
        yield event;
        if (event.type === 'done') return;
      }
      if (chunk.done) break;
    }
    // The stream closed without Ollama saying it was finished.
    throw new OllamaError('failed', 'Ollama stopped before finishing the answer');
  } finally {
    // Hang up. If the model is still writing, this is what makes it stop.
    reader.cancel().catch(() => {});
  }
}
