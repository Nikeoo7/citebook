import { MODELS } from './models.js';

/** What the server found when it looked for Ollama. */
export interface OllamaStatus {
  /** Is Ollama answering? */
  running: boolean;
  /** The models Ollama has downloaded. */
  installed: string[];
  /** The models Citebook needs that are not downloaded yet. */
  missing: string[];
}

/** The answer of GET /api/health. */
export interface HealthResponse {
  status: 'ok';
  uptimeSeconds: number;
  ollama: OllamaStatus;
}

/** One plain sentence about Ollama's state, with the fix when something is wrong. */
export function describeOllama(status: OllamaStatus): string {
  if (!status.running) {
    return 'Ollama is not running. Open the Ollama app, or run: ollama serve';
  }
  if (status.missing.length > 0) {
    const fixes = status.missing.map((name) => `ollama pull ${name}`).join(' and ');
    return `Models missing: ${status.missing.join(', ')}. Run: ${fixes}`;
  }
  return `Models ready: ${MODELS.chat} and ${MODELS.embed}`;
}
