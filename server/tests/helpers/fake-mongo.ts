import type { Collection } from 'mongodb';
import type {
  ChunkRecord,
  DocumentRecord,
  MongoCollections,
  SearchIndexInfo,
} from '../../src/documents/mongo-store';
import { cosineSimilarity } from '../../src/search/vectors';

type Row = Record<string, unknown>;

/** True when a row has every field of the filter, with the same value. */
function matches(row: Row, filter: Row = {}): boolean {
  return Object.entries(filter).every(([key, value]) => row[key] === value);
}

/**
 * A pretend MongoDB, just big enough for the store: it keeps rows in an array, remembers the
 * search pipelines it was asked to run, and answers $vectorSearch the way Atlas does (including
 * the score shape, (1 + cosine) / 2). Tests can also make chosen calls fail.
 */
export interface FakeMongo {
  collections: MongoCollections;
  documents: Row[];
  chunks: Row[];
  /** Every aggregate pipeline that was run. */
  pipelines: Row[][];
  /** The search indexes that were created, by definition. */
  createdIndexes: Row[];
  /** What the fake says exists. Starts empty, like a new collection. */
  searchIndexes: SearchIndexInfo[];
  /** Make the next call to a method fail: e.g. failNext.chunksInsertMany = new Error('boom'). */
  failNext: { chunksInsertMany?: Error; listSearchIndexes?: Error };
}

export function createFakeMongo(): FakeMongo {
  const documents: Row[] = [];
  const chunks: Row[] = [];
  const fake: FakeMongo = {
    documents,
    chunks,
    pipelines: [],
    createdIndexes: [],
    searchIndexes: [],
    failNext: {},
    collections: undefined as unknown as MongoCollections,
  };

  /** The parts shared by both collections. */
  const basics = (rows: Row[]) => ({
    async insertOne(row: Row) {
      rows.push({ ...row });
      return { acknowledged: true };
    },
    async countDocuments() {
      return rows.length;
    },
    async findOne(filter: Row) {
      const found = rows.find((row) => matches(row, filter));
      return found ? { ...found } : null;
    },
    async deleteOne(filter: Row) {
      const at = rows.findIndex((row) => matches(row, filter));
      if (at >= 0) rows.splice(at, 1);
      return { deletedCount: at >= 0 ? 1 : 0 };
    },
    async deleteMany(filter: Row) {
      let deletedCount = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matches(rows[i], filter)) {
          rows.splice(i, 1);
          deletedCount++;
        }
      }
      return { deletedCount };
    },
    find(filter: Row = {}) {
      let selected = rows.filter((row) => matches(row, filter)).map((row) => ({ ...row }));
      const cursor = {
        sort(order: Record<string, 1 | -1>) {
          const [[key, dir]] = Object.entries(order);
          selected = [...selected].sort((a, b) => {
            const x = a[key] as string | number;
            const y = b[key] as string | number;
            return (x < y ? -1 : x > y ? 1 : 0) * dir;
          });
          return cursor;
        },
        project(fields: Record<string, 0 | 1>) {
          const hidden = Object.entries(fields)
            .filter(([, keep]) => keep === 0)
            .map(([key]) => key);
          selected = selected.map((row) => {
            const copy = { ...row };
            for (const key of hidden) delete copy[key];
            return copy;
          });
          return cursor;
        },
        async toArray() {
          return selected;
        },
      };
      return cursor;
    },
  });

  const chunksCollection = {
    ...basics(chunks),
    async insertMany(list: Row[]) {
      if (fake.failNext.chunksInsertMany) {
        const error = fake.failNext.chunksInsertMany;
        fake.failNext.chunksInsertMany = undefined;
        throw error;
      }
      for (const row of list) chunks.push({ ...row });
      return { acknowledged: true };
    },
    listSearchIndexes(name?: string) {
      return {
        async toArray() {
          if (fake.failNext.listSearchIndexes) {
            const error = fake.failNext.listSearchIndexes;
            fake.failNext.listSearchIndexes = undefined;
            throw error;
          }
          return fake.searchIndexes.filter((index) => !name || index.name === name);
        },
      };
    },
    async createSearchIndex(description: Row) {
      fake.createdIndexes.push(description);
      return String(description.name);
    },
    aggregate(pipeline: Row[]) {
      fake.pipelines.push(pipeline);
      return {
        async toArray() {
          const search = (pipeline[0] as { $vectorSearch: Row }).$vectorSearch;
          const query = search.queryVector as number[];
          const scored = chunks.map((row): Row & { score: number } => ({
            ...row,
            // Atlas hands out cosine as (1 + cosine) / 2.
            score: (1 + cosineSimilarity(query, row.embedding as number[])) / 2,
          }));
          scored.sort((a, b) => b.score - a.score);
          return scored.slice(0, search.limit as number).map((row) => {
            const { _id, embedding, ...rest } = row;
            void _id;
            void embedding;
            return rest;
          });
        },
      };
    },
  };

  fake.collections = {
    documents: basics(documents) as unknown as Collection<DocumentRecord>,
    chunks: chunksCollection as unknown as Collection<ChunkRecord>,
  };
  return fake;
}
