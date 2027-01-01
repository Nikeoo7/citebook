import { createServer } from 'node:http';
import { createApp } from './app.js';
import { redactSecrets } from './config/redact.js';
import { env } from './config/env.js';
import { connectMongoStore } from './documents/mongo-store.js';
import { createMemoryStore, type DocumentStore } from './documents/store.js';

let store: DocumentStore;
let closeStore = async () => {};

if (env.MONGODB_URI) {
  try {
    ({ store, close: closeStore } = await connectMongoStore(env.MONGODB_URI, env.MONGODB_DB));
    console.log(`Documents are saved in MongoDB (database "${env.MONGODB_DB}")`);
  } catch (error) {
    // The connection string is a secret: make sure no part of it reaches the log.
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`Could not set up MongoDB: ${redactSecrets(reason, env.MONGODB_URI)}`);
    console.error(
      'Check MONGODB_URI in server/.env, and that your IP address is allowed in Atlas (Network Access).',
    );
    process.exit(1);
  }
} else {
  store = createMemoryStore();
  console.log('Documents are kept in memory (set MONGODB_URI in server/.env to save them)');
}

const server = createServer(createApp({ documents: store }));

server.listen(env.PORT, () => {
  console.log(`Citebook server listening on http://localhost:${env.PORT}`);
});

// Stop cleanly when the process is asked to quit (Ctrl+C, or a host redeploying).
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 10_000).unref(); // never hang forever
  server.close(() => {
    closeStore().finally(() => process.exit(0));
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
