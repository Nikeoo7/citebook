import { type Chunk } from '@citebook/shared';
import type { EmbedFn } from '../llm/ollama.js';
import { CHUNK_SETTINGS, chunkText, normalizeText, type ChunkOptions } from './chunker.js';

/** A chunk together with its embedding: the numbers that stand for its meaning. */
export interface EmbeddedChunk extends Chunk {
  embedding: number[];
}

/** A document that is ready to be stored: tidied, cut into chunks, and every chunk embedded. */
export interface NewDocument {
  title: string;
  /** The text after normalizeText. Chunk positions point into this text. */
  text: string;
  chunks: EmbeddedChunk[];
}

/**
 * Gets a document ready for storing: tidy the text, cut it into chunks, and turn every chunk
 * into an embedding. Nothing is stored here, so if the embedding step fails, nothing is left
 * half-done.
 */
export async function ingestDocument(
  { title, text }: { title: string; text: string },
  embed: EmbedFn,
  chunkOptions: ChunkOptions = CHUNK_SETTINGS,
): Promise<NewDocument> {
  const normalized = normalizeText(text);
  const chunks = chunkText(normalized, chunkOptions);
  const vectors = chunks.length > 0 ? await embed(chunks.map((chunk) => chunk.text)) : [];

  if (vectors.length !== chunks.length) {
    throw new Error(`Got ${vectors.length} embeddings for ${chunks.length} chunks`);
  }
  return {
    title: title.trim(),
    text: normalized,
    chunks: chunks.map((chunk, i) => ({ ...chunk, embedding: vectors[i] })),
  };
}
