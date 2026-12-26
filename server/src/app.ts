import type { OllamaStatus } from '@citebook/shared';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { checkOllama } from './llm/ollama.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { healthRouter } from './routes/health.js';

interface AppOptions {
  /** How to find out about Ollama. Tests pass a pretend one. */
  getOllamaStatus?: () => Promise<OllamaStatus>;
}

// Building the app in a function (separate from listen) lets tests create it without a real server.
export function createApp({
  getOllamaStatus = () => checkOllama(env.OLLAMA_URL),
}: AppOptions = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRouter(getOllamaStatus));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
