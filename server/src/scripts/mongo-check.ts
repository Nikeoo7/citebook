/**
 * Checks your MongoDB Atlas setup, step by step, without changing any of your documents.
 *
 *   npm run mongo-check
 *
 * It connects, makes sure the vector search index exists, and says whether the index is ready.
 * It never prints the connection string.
 */
import { MongoClient } from 'mongodb';
import { redactSecrets } from '../config/redact.js';
import { env } from '../config/env.js';
import {
  ensureVectorIndex,
  findVectorIndex,
  VECTOR_INDEX_NAME,
  type ChunkRecord,
} from '../documents/mongo-store.js';

const uri = env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI is empty. Put your Atlas connection string in server/.env first.');
  process.exit(1);
}

const client = new MongoClient(uri, { appName: 'citebook', serverSelectionTimeoutMS: 10_000 });
try {
  console.log('1. Connecting to Atlas...');
  await client.connect();
  const db = client.db(env.MONGODB_DB);
  await db.command({ ping: 1 });
  console.log(`   Connected. Database: "${env.MONGODB_DB}"`);

  console.log('2. Checking the search index...');
  const chunks = db.collection<ChunkRecord>('chunks');
  if ((await db.listCollections({ name: 'chunks' }).toArray()).length === 0) {
    await db.createCollection('chunks');
    console.log('   Created the "chunks" collection.');
  }
  await ensureVectorIndex(chunks);
  const index = await findVectorIndex(chunks);
  console.log(`   Index "${VECTOR_INDEX_NAME}": ${index?.status ?? 'missing'}`);
  console.log(
    index?.queryable
      ? '   It is ready. You can start the server: npm run dev'
      : '   It is still being built. Run this again in a minute (Atlas needs a little time).',
  );
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(`Failed: ${redactSecrets(reason, uri)}`);
  console.error('Check the connection string, the database user, and Network Access in Atlas.');
  process.exitCode = 1;
} finally {
  await client.close();
}
