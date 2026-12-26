import { MODELS, findMissingModels, type ChatMessage, type OllamaStatus } from '@citebook/shared';

/** Ollama is called with plain HTTP. Tests pass in a pretend fetch, so no real Ollama is needed. */
type FetchFn = typeof fetch;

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

/**
 * Sends a conversation and waits for the whole answer: messages in, one message out.
 * (Step 3 changes this to stream the words as they are written.)
 * Failures are turned into an OllamaError, so callers can explain them in plain words.
 */
export async function chatOnce(
  baseUrl: string,
  { model, messages, temperature, maxTokens }: ChatOptions,
  fetchFn: FetchFn = fetch,
): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // stream: false = "send everything at once when you are done".
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        options: { temperature, num_predict: maxTokens },
      }),
      // The first answer is slow: the model has to be loaded into memory first.
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new OllamaError('failed', 'Ollama took too long to answer');
    }
    throw new OllamaError('not-running', 'Could not reach Ollama');
  }

  // Ollama answers 404 when it does not have the model.
  if (res.status === 404) {
    throw new OllamaError('model-missing', `Ollama does not have the model "${model}"`);
  }
  if (!res.ok) throw new OllamaError('failed', `Ollama answered ${res.status}`);

  const body = (await res.json()) as {
    message?: { content?: string };
    eval_count?: number;
    total_duration?: number; // nanoseconds
  };
  return {
    text: (body.message?.content ?? '').trim(),
    tokens: body.eval_count ?? 0,
    seconds: (body.total_duration ?? 0) / 1e9,
    model,
  };
}
