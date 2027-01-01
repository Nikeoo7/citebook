import { EMBEDDING_DIMENSIONS, MODELS, type OllamaStatus } from '@citebook/shared';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import type { ChunkOptions } from './documents/chunker.js';
import { createMemoryStore, type DocumentStore } from './documents/store.js';
import {
  chatOnce,
  chatStream,
  chatWithTools,
  checkOllama,
  embed as embedTexts,
  type EmbedFn,
  type ToolChatFn,
} from './llm/ollama.js';
import { CHAT_SETTINGS } from './llm/settings.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { agentRouter } from './routes/agent.js';
import { askRouter } from './routes/ask.js';
import { chatRouter, type ChatFn, type ChatStreamFn } from './routes/chat.js';
import { documentsRouter } from './routes/documents.js';
import { healthRouter } from './routes/health.js';
import { searchRouter } from './routes/search.js';

interface AppOptions {
  /** How to find out about Ollama. Tests pass a pretend one. */
  getOllamaStatus?: () => Promise<OllamaStatus>;
  /** How to ask the model for a whole answer. Tests pass a pretend one. */
  chat?: ChatFn;
  /** How to ask the model for an answer piece by piece. Tests pass a pretend one. */
  stream?: ChatStreamFn;
  /** How to ask the model for one step that may use tools. Tests pass a pretend one. */
  agentChat?: ToolChatFn;
  /** Where documents are kept. Tests pass a fresh one each time. */
  documents?: DocumentStore;
  /** How to turn texts into vectors. Tests pass a pretend one. */
  embed?: EmbedFn;
  /** How to cut documents into chunks. Tests pass small sizes. */
  chunk?: ChunkOptions;
}

// Building the app in a function (separate from listen) lets tests create it without a real server.
export function createApp({
  getOllamaStatus = () => checkOllama(env.OLLAMA_URL),
  chat = (messages) => chatOnce(env.OLLAMA_URL, { model: MODELS.chat, messages, ...CHAT_SETTINGS }),
  stream = (messages, signal) =>
    chatStream(env.OLLAMA_URL, { model: MODELS.chat, messages, signal, ...CHAT_SETTINGS }),
  agentChat = (messages, tools, signal) =>
    chatWithTools(env.OLLAMA_URL, {
      model: env.AGENT_MODEL ?? MODELS.chat,
      messages,
      tools,
      signal,
      ...CHAT_SETTINGS,
    }),
  documents = createMemoryStore(),
  embed = (texts) =>
    embedTexts(env.OLLAMA_URL, {
      model: MODELS.embed,
      input: texts,
      dimensions: EMBEDDING_DIMENSIONS,
    }),
  chunk,
}: AppOptions = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN }));
  app.use(express.json({ limit: '1mb' }));

  app.use(
    '/api/health',
    healthRouter(getOllamaStatus, () => documents.status()),
  );
  app.use('/api/chat', chatRouter({ chat, stream }));
  app.use('/api/agent', agentRouter({ store: documents, embed, chat: agentChat }));
  app.use('/api/ask', askRouter({ store: documents, embed, stream }));
  app.use('/api/documents', documentsRouter({ store: documents, embed, chunk }));
  app.use('/api/search', searchRouter({ store: documents, embed }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
