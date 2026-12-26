import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';

const server = createServer(createApp());

server.listen(env.PORT, () => {
  console.log(`Citebook server listening on http://localhost:${env.PORT}`);
});

// Stop cleanly when the process is asked to quit (Ctrl+C, or a host redeploying).
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 10_000).unref(); // never hang forever
  server.close(() => process.exit(0));
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
