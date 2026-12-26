import { MODELS, type OllamaStatus } from '@citebook/shared';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { checkOllama, chatOnce } from './llm/ollama.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { chatRouter, type ChatFn } from './routes/chat.js';
import { healthRouter } from './routes/health.js';

interface AppOptions {
  /** How to find out about Ollama. Tests pass a pretend one. */
  getOllamaStatus?: () => Promise<OllamaStatus>;
  /** How to ask the model. Tests pass a pretend one. */
  chat?: ChatFn;
}

// Building the app in a function (separate from listen) lets tests create it without a real server.
export function createApp({
  getOllamaStatus = () => checkOllama(env.OLLAMA_URL),
  chat = (messages) =>
    chatOnce(env.OLLAMA_URL, {
      model: MODELS.chat,
      messages,
      // Low = steady, repeatable answers. A question about documents should not be creative.
      temperature: 0.2,
      // A safety stop. About 300 tokens is a few short paragraphs.
      maxTokens: 300,
    }),
}: AppOptions = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRouter(getOllamaStatus));
  app.use('/api/chat', chatRouter(chat));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
