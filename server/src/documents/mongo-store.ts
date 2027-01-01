import { randomUUID } from 'node:crypto';
import {
  EMBEDDING_DIMENSIONS,
  MAX_DOCUMENTS,
  type Chunk,
  type DocumentSummary,
  type SearchHit,
} from '@citebook/shared';
import { MongoClient, type Collection } from 'mongodb';
import type { DocumentStore } from './store.js';
import { DocumentLimitError } from './store.js';

/** The name of the vector search index on the chunks collection. */
export const VECTOR_INDEX_NAME = 'chunk_embeddings';

/** One document, as saved in the `documents` collection. */
export interface DocumentRecord {
  _id: string;
  title: string;
  chars: number;
  chunkCount: number;
  /** An ISO date string. */
  createdAt: string;
}

/**
 * One chunk, as saved in the `chunks` collection. It repeats the document's id and title, so a
 * search result is complete without a second lookup.
 */
export interface ChunkRecord {
  _id: string;
  documentId: string;
  documentTitle: string;
  index: number;
  text: string;
  start: number;
  end: number;
  /** The meaning numbers. This is the field the vector search index looks at. */
  embedding: number[];
}

/**
 * What Atlas tells us about a search index. The driver only types the name, but Atlas also sends
 * these fields, so they are described here once.
 */
export interface SearchIndexInfo {
  name: string;
  /** "PENDING", "BUILDING", "READY", "FAILED", ... */
  status?: string;
  /** True when the index can answer searches right now. */
  queryable?: boolean;
  latestDefinition?: {
    fields?: Array<{ path?: string; numDimensions?: number; similarity?: string }>;
  };
}

/** Looks up our vector search index by name. Undefined when it does not exist (yet). */
export async function findVectorIndex(
  chunks: Collection<ChunkRecord>,
): Promise<SearchIndexInfo | undefined> {
  const [index] = (await chunks
    .listSearchIndexes(VECTOR_INDEX_NAME)
    .toArray()) as SearchIndexInfo[];
  return index;
}

export interface MongoCollections {
  documents: Collection<DocumentRecord>;
  chunks: Collection<ChunkRecord>;
}

interface MongoStoreOptions {
  /** Shown in the health answer. */
  database?: string;
  maxDocuments?: number;
  newId?: () => string;
  now?: () => Date;
}

const toSummary = (record: DocumentRecord): DocumentSummary => ({
  id: record._id,
  title: record.title,
  chars: record.chars,
  chunkCount: record.chunkCount,
  createdAt: record.createdAt,
});

/**
 * Atlas gives cosine scores as (1 + cosine) / 2, a number from 0 to 1. This turns it back into
 * the plain cosine (1 = same meaning, 0 = unrelated) that the in-memory store gives, so the
 * numbers on screen mean the same thing with either store.
 */
export function atlasScoreToCosine(score: number): number {
  return Math.max(-1, Math.min(1, 2 * score - 1));
}

/**
 * Keeps documents and chunks in MongoDB, and searches them with Atlas Vector Search. It works on
 * two collections it is given, so tests can hand it a pretend pair and never touch a real database.
 */
export function createMongoStore(
  { documents, chunks }: MongoCollections,
  {
    database = 'citebook',
    maxDocuments = MAX_DOCUMENTS,
    newId = randomUUID,
    now = () => new Date(),
  }: MongoStoreOptions = {},
): DocumentStore {
  return {
    async add(input) {
      if ((await documents.countDocuments()) >= maxDocuments) {
        throw new DocumentLimitError(maxDocuments);
      }

      const record: DocumentRecord = {
        _id: newId(),
        title: input.title,
        chars: input.text.length,
        chunkCount: input.chunks.length,
        createdAt: now().toISOString(),
      };
      await documents.insertOne(record);

      try {
        if (input.chunks.length > 0) {
          await chunks.insertMany(
            input.chunks.map((chunk) => ({
              _id: `${record._id}:${chunk.index}`,
              documentId: record._id,
              documentTitle: record.title,
              index: chunk.index,
              text: chunk.text,
              start: chunk.start,
              end: chunk.end,
              embedding: chunk.embedding,
            })),
          );
        }
      } catch (error) {
        // Do not leave a document behind that has no (or only some) chunks.
        await Promise.allSettled([
          documents.deleteOne({ _id: record._id }),
          chunks.deleteMany({ documentId: record._id }),
        ]);
        throw error;
      }
      return toSummary(record);
    },

    async list() {
      const records = await documents.find().sort({ createdAt: 1 }).toArray();
      return records.map(toSummary);
    },

    async get(id) {
      const record = await documents.findOne({ _id: id });
      if (!record) return undefined;
      // `embedding: 0` leaves the long lists of numbers out: the browser never needs them.
      const rows = await chunks
        .find({ documentId: id })
        .project<Omit<ChunkRecord, 'embedding'>>({ embedding: 0 })
        .sort({ index: 1 })
        .toArray();
      const chunkList: Chunk[] = rows.map(({ index, text, start, end }) => ({
        index,
        text,
        start,
        end,
      }));
      return { document: toSummary(record), chunks: chunkList };
    },

    async remove(id) {
      // Chunks first: a chunk without its document would still show up in searches.
      await chunks.deleteMany({ documentId: id });
      const { deletedCount } = await documents.deleteOne({ _id: id });
      return deletedCount > 0;
    },

    async search(vector, limit) {
      const rows = await chunks
        .aggregate<Omit<ChunkRecord, '_id' | 'embedding'> & { score: number }>([
          {
            // Must be the first stage. Atlas finds the chunks whose embedding is nearest.
            $vectorSearch: {
              index: VECTOR_INDEX_NAME,
              path: 'embedding',
              queryVector: vector,
              // How many chunks Atlas looks at before choosing the best `limit`. More is slower
              // and more careful. 20 times the limit is a usual start.
              numCandidates: Math.min(10_000, Math.max(100, limit * 20)),
              limit,
            },
          },
          {
            $project: {
              _id: 0,
              documentId: 1,
              documentTitle: 1,
              index: 1,
              text: 1,
              start: 1,
              end: 1,
              score: { $meta: 'vectorSearchScore' },
            },
          },
        ])
        .toArray();

      return rows.map((row): SearchHit => ({
        score: atlasScoreToCosine(row.score),
        documentId: row.documentId,
        documentTitle: row.documentTitle,
        chunk: { index: row.index, text: row.text, start: row.start, end: row.end },
      }));
    },

    async status() {
      try {
        const index = await findVectorIndex(chunks);
        return { kind: 'mongodb', database, indexReady: index?.queryable === true };
      } catch {
        // A database that cannot be reached is simply "not ready": the health route must still answer.
        return { kind: 'mongodb', database, indexReady: false };
      }
    },
  };
}

/**
 * Makes sure the vector search index exists. If it does not, it is created (Atlas then builds it,
 * which takes a minute or so). If an index with this name exists but is set up for different
 * vectors, it stops with a clear message: a mismatch would silently break search.
 */
export async function ensureVectorIndex(chunks: Collection<ChunkRecord>): Promise<void> {
  const existing = await findVectorIndex(chunks);

  if (!existing) {
    await chunks.createSearchIndex({
      name: VECTOR_INDEX_NAME,
      type: 'vectorSearch',
      definition: {
        fields: [
          {
            type: 'vector',
            path: 'embedding',
            numDimensions: EMBEDDING_DIMENSIONS,
            similarity: 'cosine',
          },
        ],
      },
    });
    return;
  }

  const field = existing.latestDefinition?.fields?.find((f) => f.path === 'embedding');
  if (field && (field.numDimensions !== EMBEDDING_DIMENSIONS || field.similarity !== 'cosine')) {
    throw new Error(
      `The search index "${VECTOR_INDEX_NAME}" exists, but it is set up for ${field.numDimensions} numbers and "${field.similarity}". ` +
        `Citebook needs ${EMBEDDING_DIMENSIONS} and "cosine". Delete that index in Atlas (Search & Vector Search), then start the server again.`,
    );
  }
}

export interface ConnectedStore {
  store: DocumentStore;
  /** Closes the connection. Call it when the server stops. */
  close(): Promise<void>;
}

/**
 * Connects to MongoDB, prepares the collections and the indexes, and returns the store.
 * The connection string is a secret: it is used here and never logged or put in a message.
 */
export async function connectMongoStore(
  uri: string,
  databaseName: string,
): Promise<ConnectedStore> {
  const client = new MongoClient(uri, { appName: 'citebook', serverSelectionTimeoutMS: 10_000 });
  await client.connect();

  try {
    const db = client.db(databaseName);
    const documents = db.collection<DocumentRecord>('documents');
    const chunks = db.collection<ChunkRecord>('chunks');

    // A search index can only be created on a collection that exists.
    if ((await db.listCollections({ name: 'chunks' }).toArray()).length === 0) {
      await db.createCollection('chunks');
    }
    await documents.createIndex({ createdAt: 1 });
    await chunks.createIndex({ documentId: 1, index: 1 });
    await ensureVectorIndex(chunks);

    return {
      store: createMongoStore({ documents, chunks }, { database: databaseName }),
      close: () => client.close(),
    };
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}
