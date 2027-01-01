import type { DocumentStore } from '../documents/store.js';
import type { EmbedFn, ToolChatFn } from '../llm/ollama.js';
import { Router } from 'express';
import { runAgent } from '../agent/run.js';
import { readQuestion } from './chat.js';
import { streamEvents } from './ndjson.js';

interface AgentRouterOptions {
  store: DocumentStore;
  embed: EmbedFn;
  chat: ToolChatFn;
}

export function agentRouter({ store, embed, chat }: AgentRouterOptions) {
  const router = Router();

  /**
   * POST /api/agent/stream: a question in, and the model decides whether to look in the documents
   * first. Events come as JSON lines: a "tool" line each time a tool ran, the sources it found,
   * then the answer.
   */
  router.post('/stream', async (req, res) => {
    const read = readQuestion(req.body);
    if ('problem' in read) {
      res.status(400).json({ error: { message: read.problem } });
      return;
    }

    await streamEvents(res, (signal) =>
      // Fresh sources for every question: numbers start again at [1].
      runAgent({
        question: read.question,
        chat,
        context: { store, embed, sources: [] },
        signal,
      }),
    );
  });

  return router;
}
