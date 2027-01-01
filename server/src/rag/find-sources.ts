import type { Source } from '@citebook/shared';
import type { DocumentStore } from '../documents/store.js';
import type { EmbedFn } from '../llm/ollama.js';
import { toSources } from './prompt.js';
import { ASK_SETTINGS } from './settings.js';

/**
 * Finds the passages to answer a question from: turn the question into numbers, take the closest
 * chunks, and keep only those that are close enough. Used by the ask route and by the evals, so
 * what is measured is exactly what the app does.
 */
export async function findSources(
  question: string,
  store: DocumentStore,
  embed: EmbedFn,
): Promise<Source[]> {
  const [vector] = await embed([question]);
  const hits = await store.search(vector, ASK_SETTINGS.topK);
  return toSources(hits.filter((hit) => hit.score >= ASK_SETTINGS.minScore));
}
