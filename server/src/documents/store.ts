import { randomUUID } from 'node:crypto';
import { MAX_DOCUMENTS, type Chunk, type SearchHit } from '@citebook/shared';
import { cosineSimilarity } from '../search/vectors.js';
import type { NewDocument } from './ingest.js';

/** A document as the server hands it out: the text and the chunks, without the embeddings. */
export interface StoredDocument {
  id: string;
  title: string;
  /** The text after normalizeText. Chunk positions point into this text. */
  text: string;
  chunks: Chunk[];
  /** An ISO date string. */
  createdAt: string;
}

/** Thrown when the app already holds as many documents as it allows. */
export class DocumentLimitError extends Error {
  constructor(readonly limit: number) {
    super(`The limit of ${limit} documents is reached`);
    this.name = 'DocumentLimitError';
  }
}

/**
 * Where documents are kept, and where "which chunks mean something like this?" is answered.
 * Every method is async on purpose: today documents live in memory, and in the next part they
 * move to a database, which has to be waited for. The routes will not change.
 */
export interface DocumentStore {
  add(document: NewDocument): Promise<StoredDocument>;
  list(): Promise<StoredDocument[]>;
  get(id: string): Promise<StoredDocument | undefined>;
  /** Returns false when there was no such document. */
  remove(id: string): Promise<boolean>;
  /** The chunks whose meaning is closest to `vector`, the closest first. */
  search(vector: number[], limit: number): Promise<SearchHit[]>;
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
  const documents = new Map<string, { document: StoredDocument; vectors: number[][] }>();

  return {
    async add(input) {
      if (documents.size >= maxDocuments) throw new DocumentLimitError(maxDocuments);
      const document: StoredDocument = {
        id: newId(),
        title: input.title,
        text: input.text,
        // The browser never needs the vectors, so they are kept apart from the chunks.
        chunks: input.chunks.map(({ index, text, start, end }) => ({ index, text, start, end })),
        createdAt: now().toISOString(),
      };
      documents.set(document.id, {
        document,
        vectors: input.chunks.map((chunk) => chunk.embedding),
      });
      return document;
    },

    async list() {
      return [...documents.values()].map((entry) => entry.document);
    },

    async get(id) {
      return documents.get(id)?.document;
    },

    async remove(id) {
      return documents.delete(id);
    },

    async search(vector, limit) {
      const hits: SearchHit[] = [];
      for (const { document, vectors } of documents.values()) {
        document.chunks.forEach((chunk, i) => {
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
  };
}
