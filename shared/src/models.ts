/**
 * The two small models Citebook uses. Both run on your own computer through Ollama,
 * so there is no account, no key and no cost.
 */
export const MODELS = {
  /** Writes the answers. About 0.4 GB on disk. */
  chat: 'qwen2.5:0.5b',
  /** Turns text into "meaning numbers" so we can search by meaning. About 46 MB. */
  embed: 'all-minilm',
} as const;

/**
 * How many numbers the embedding model gives for one piece of text. A vector database needs to
 * know this in advance, and we check every answer against it, so a different model cannot
 * quietly break the search.
 */
export const EMBEDDING_DIMENSIONS = 384;

export type ModelRole = keyof typeof MODELS;

/**
 * Which of the wanted models are not installed yet?
 * Ollama lists a model without a tag as "name:latest", so "all-minilm" matches "all-minilm:latest".
 */
export function findMissingModels(
  installed: readonly string[],
  wanted: readonly string[],
): string[] {
  const have = new Set(installed);
  return wanted.filter((name) => !have.has(name) && !have.has(`${name}:latest`));
}
