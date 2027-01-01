import { randomUUID } from 'node:crypto';
import {
  MAX_DOCUMENTS,
  type DocumentDetailResponse,
  type DocumentSummary,
  type SearchHit,
  type StorageStatus,
} from '@citebook/shared';
import { cosineSimilarity } from '../search/vectors.js';
import type { NewDocument } from './ingest.js';

/** Thrown when the app already holds as many documents as it allows. */
export class DocumentLimitError extends Error {
  constructor(readonly limit: number) {
    super(`The limit of ${limit} documents is reached`);
    this.name = 'DocumentLimitError';
  }
}

/**
 * Where documents are kept, and where "which chunks mean something like this?" is answered.
 * There are two of them: one that keeps everything in memory, and one that uses MongoDB Atlas.
 * The routes work with either, because both do exactly the same things.
 *
 * Nothing handed out contains embeddings: the browser never needs the vectors.
 */
export interface DocumentStore {
  add(document: NewDocument): Promise<DocumentSummary>;
  /** Oldest first. */
  list(): Promise<DocumentSummary[]>;
  /** One document with all of its chunks, or undefined when there is no such document. */
  get(id: string): Promise<DocumentDetailResponse | undefined>;
  /** Returns false when there was no such document. */
  remove(id: string): Promise<boolean>;
  /** The chunks whose meaning is closest to `vector`, the closest first. */
  search(vector: number[], limit: number): Promise<SearchHit[]>;
  /** Where the documents are kept, and whether search is ready. */
  status(): Promise<StorageStatus>;
}

interface MemoryStoreOptions {
  maxDocuments?: number;
  /** Tests pass fixed ones, so results are predictable. */
  newId?: () => string;
  now?: () => Date;
}

/**
 * Keeps documents and their embeddings in memory. They are gone when the server restarts.
 * Searching compares the question with every chunk, one by one (fine for a few hundred chunks).
 */
export function createMemoryStore({
  maxDocuments = MAX_DOCUMENTS,
  newId = randomUUID,
  now = () => new Date(),
}: MemoryStoreOptions = {}): DocumentStore {
  // A Map remembers the order things were added in, so the list is oldest first.
  const documents = new Map<string, DocumentDetailResponse & { vectors: number[][] }>();

  return {
    async add(input) {
      if (documents.size >= maxDocuments) throw new DocumentLimitError(maxDocuments);
      const document: DocumentSummary = {
        id: newId(),
        title: input.title,
        chars: input.text.length,
        chunkCount: input.chunks.length,
        createdAt: now().toISOString(),
      };
      documents.set(document.id, {
        document,
        // The vectors are kept apart from the chunks, so they can never leak out with them.
        chunks: input.chunks.map(({ index, text, start, end }) => ({ index, text, start, end })),
        vectors: input.chunks.map((chunk) => chunk.embedding),
      });
      return document;
    },

    async list() {
      return [...documents.values()].map((entry) => entry.document);
    },

    async get(id) {
      const entry = documents.get(id);
      return entry && { document: entry.document, chunks: entry.chunks };
    },

    async remove(id) {
      return documents.delete(id);
    },

    async search(vector, limit) {
      const hits: SearchHit[] = [];
      for (const { document, chunks, vectors } of documents.values()) {
        chunks.forEach((chunk, i) => {
          hits.push({
            score: cosineSimilarity(vector, vectors[i]),
            documentId: document.id,
            documentTitle: document.title,
            chunk,
          });
        });
      }
      // Best first. Equal scores keep the order the chunks were added in.
      return hits.sort((a, b) => b.score - a.score).slice(0, limit);
    },

    async status() {
      return { kind: 'memory' };
    },
  };
}
