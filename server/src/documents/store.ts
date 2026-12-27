import { randomUUID } from 'node:crypto';
import { MAX_DOCUMENTS, type Chunk } from '@citebook/shared';
import { CHUNK_SETTINGS, chunkText, normalizeText, type ChunkOptions } from './chunker.js';

/** A document as the server keeps it: the text and the chunks made from it. */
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
 * Where documents are kept. Every method is async on purpose: today documents live in memory,
 * and in Step 5 they move to a database, which has to be waited for. The routes will not change.
 */
export interface DocumentStore {
  add(title: string, text: string): Promise<StoredDocument>;
  list(): Promise<StoredDocument[]>;
  get(id: string): Promise<StoredDocument | undefined>;
  /** Returns false when there was no such document. */
  remove(id: string): Promise<boolean>;
}

interface MemoryStoreOptions {
  maxDocuments?: number;
  chunk?: ChunkOptions;
  /** Tests pass fixed ones, so results are predictable. */
  newId?: () => string;
  now?: () => Date;
}

/** Keeps documents in memory. They are gone when the server restarts (Step 5 fixes that). */
export function createMemoryStore({
  maxDocuments = MAX_DOCUMENTS,
  chunk = CHUNK_SETTINGS,
  newId = randomUUID,
  now = () => new Date(),
}: MemoryStoreOptions = {}): DocumentStore {
  // A Map remembers the order things were added in, so the list is oldest first.
  const documents = new Map<string, StoredDocument>();

  return {
    async add(title, text) {
      if (documents.size >= maxDocuments) throw new DocumentLimitError(maxDocuments);
      const normalized = normalizeText(text);
      const document: StoredDocument = {
        id: newId(),
        title: title.trim(),
        text: normalized,
        chunks: chunkText(normalized, chunk),
        createdAt: now().toISOString(),
      };
      documents.set(document.id, document);
      return document;
    },
    async list() {
      return [...documents.values()];
    },
    async get(id) {
      return documents.get(id);
    },
    async remove(id) {
      return documents.delete(id);
    },
  };
}
