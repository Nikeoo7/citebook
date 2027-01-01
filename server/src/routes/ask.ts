import { type ChatStreamEvent, type Source } from '@citebook/shared';
import { Router } from 'express';
import type { DocumentStore } from '../documents/store.js';
import { OllamaError, type EmbedFn } from '../llm/ollama.js';
import {
  buildAskMessages,
  NOT_FOUND_ANSWER,
  NO_DOCUMENTS_ANSWER,
  toSources,
} from '../rag/prompt.js';
import { ASK_SETTINGS } from '../rag/settings.js';
import { readQuestion } from './chat.js';
import type { ChatStreamFn } from './chat.js';
import { sendOllamaError, streamEvents } from './ndjson.js';

interface AskRouterOptions {
  store: DocumentStore;
  embed: EmbedFn;
  stream: ChatStreamFn;
}

/** An answer that needs no model: a fixed sentence, shown like any other answer. */
async function* fixedAnswer(text: string): AsyncGenerator<ChatStreamEvent> {
  yield { type: 'sources', sources: [] };
  yield { type: 'token', text };
  // Nothing was written by a model, so the numbers say so.
  yield { type: 'done', tokens: 0, seconds: 0, model: 'none' };
}

/**
 * Sends the sources first, then the model's answer. It asks the model for its first piece BEFORE
 * sending the sources, so a model that is not running still gives an ordinary 503 error instead
 * of a half-started answer.
 */
async function* sourcesThenAnswer(
  sources: Source[],
  answer: AsyncIterable<ChatStreamEvent>,
): AsyncGenerator<ChatStreamEvent> {
  const iterator = answer[Symbol.asyncIterator]();
  try {
    let step = await iterator.next();
    yield { type: 'sources', sources };
    while (!step.done) {
      yield step.value;
      step = await iterator.next();
    }
  } finally {
    await iterator.return?.(); // hang up on the model if the browser left early
  }
}

export function askRouter({ store, embed, stream }: AskRouterOptions) {
  const router = Router();

  /**
   * POST /api/ask/stream: a question in, an answer built from the documents out, as JSON lines.
   *
   * 1. Turn the question into numbers (embedding) and find the closest chunks.
   * 2. Keep only chunks that are close enough. If none are, say so without asking the model.
   * 3. Give the model the numbered chunks and the question, and stream its answer back, with
   *    the chunks sent first so the screen can show where the answer comes from.
   */
  router.post('/stream', async (req, res) => {
    const read = readQuestion(req.body);
    if ('problem' in read) {
      res.status(400).json({ error: { message: read.problem } });
      return;
    }

    let sources: Source[];
    try {
      if ((await store.list()).length === 0) {
        await streamEvents(res, () => fixedAnswer(NO_DOCUMENTS_ANSWER));
        return;
      }
      const [vector] = await embed([read.question]);
      const hits = await store.search(vector, ASK_SETTINGS.topK);
      sources = toSources(hits.filter((hit) => hit.score >= ASK_SETTINGS.minScore));
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error; // a real bug: the error handler answers 500
      sendOllamaError(res, error);
      return;
    }

    if (sources.length === 0) {
      await streamEvents(res, () => fixedAnswer(NOT_FOUND_ANSWER));
      return;
    }

    const messages = buildAskMessages(read.question, sources);
    await streamEvents(res, (signal) => sourcesThenAnswer(sources, stream(messages, signal)));
  });

  return router;
}
