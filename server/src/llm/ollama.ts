import { MODELS, findMissingModels, type OllamaStatus } from '@citebook/shared';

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

export interface GenerateResult {
  /** What the model wrote. */
  text: string;
  /** How many tokens (small pieces of words) it wrote. */
  tokens: number;
  /** How long the whole thing took. */
  seconds: number;
}

/**
 * Sends one prompt and waits for the whole answer. This is the simplest way to talk to a model:
 * text in, text out. (Step 3 changes it to stream the words as they are written.)
 */
export async function generateOnce(
  baseUrl: string,
  model: string,
  prompt: string,
  fetchFn: FetchFn = fetch,
): Promise<GenerateResult> {
  const res = await fetchFn(`${baseUrl}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // stream: false = "send everything at once when you are done".
    body: JSON.stringify({ model, prompt, stream: false }),
    // The first answer is slow: the model has to be loaded into memory first.
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Ollama answered ${res.status}: ${await res.text()}`);

  const body = (await res.json()) as {
    response: string;
    eval_count?: number;
    total_duration?: number; // nanoseconds
  };
  return {
    text: body.response.trim(),
    tokens: body.eval_count ?? 0,
    seconds: (body.total_duration ?? 0) / 1e9,
  };
}
