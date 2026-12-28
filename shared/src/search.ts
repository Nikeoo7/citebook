import type { Chunk } from './documents.js';

/** The longest search text. About one chunk: the embedding model reads only a short text. */
export const MAX_QUERY_LENGTH = 500;

/** How many results a search gives when it is not told. */
export const DEFAULT_SEARCH_LIMIT = 4;

/** The most results a search may ask for. */
export const MAX_SEARCH_LIMIT = 10;

/** The body of POST /api/search. */
export interface SearchRequest {
  query: string;
  /** How many results to give back. */
  limit?: number;
}

/** One search result: a chunk, and how close its meaning is to the search. */
export interface SearchHit {
  /**
   * Cosine similarity: 1 means the same meaning, around 0 means unrelated. Only useful for
   * comparing results of the same search with each other.
   */
  score: number;
  documentId: string;
  documentTitle: string;
  chunk: Chunk;
}

/** The answer of POST /api/search. The best match is first. */
export interface SearchResponse {
  query: string;
  hits: SearchHit[];
}
