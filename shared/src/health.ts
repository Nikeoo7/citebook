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

/** Where documents are kept, as the server reports it. */
export type StorageStatus =
  /** In the server's memory: gone when the server restarts. */
  | { kind: 'memory' }
  /** In MongoDB Atlas. `indexReady` is false while the vector search index is still being built. */
  | { kind: 'mongodb'; database: string; indexReady: boolean };

/** The answer of GET /api/health. */
export interface HealthResponse {
  status: 'ok';
  uptimeSeconds: number;
  ollama: OllamaStatus;
  storage: StorageStatus;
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

/** One plain sentence about where documents are kept, with a warning when search is not ready. */
export function describeStorage(status: StorageStatus): string {
  if (status.kind === 'memory') {
    return 'Documents are kept in memory and are lost when the server restarts';
  }
  if (!status.indexReady) {
    return `Documents are saved in MongoDB (${status.database}). The search index is not ready yet: search may find nothing for a minute or two`;
  }
  return `Documents are saved in MongoDB (${status.database}), and search is ready`;
}
