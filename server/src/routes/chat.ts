import {
  MAX_MESSAGE_LENGTH,
  type ChatMessage,
  type ChatResponse,
  type ChatStreamEvent,
} from '@citebook/shared';
import { Router } from 'express';
import { z } from 'zod';
import { OllamaError, type ChatResult } from '../llm/ollama.js';
import { SYSTEM_PROMPT } from '../llm/prompts.js';
import { sendOllamaError, streamEvents } from './ndjson.js';

/** Sends a conversation to the model and waits for the whole answer. Tests pass a pretend one. */
export type ChatFn = (messages: ChatMessage[]) => Promise<ChatResult>;

/**
 * Sends a conversation to the model and returns the answer piece by piece. The signal fires when
 * the browser goes away, so the model can be told to stop.
 */
export type ChatStreamFn = (
  messages: ChatMessage[],
  signal: AbortSignal,
) => AsyncIterable<ChatStreamEvent>;

const bodySchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Type a question first')
    .max(MAX_MESSAGE_LENGTH, `Keep the question under ${MAX_MESSAGE_LENGTH} characters`),
});

/** Checks the request body. Returns the question, or the explanation to send back. */
export function readQuestion(body: unknown): { question: string } | { problem: string } {
  const parsed = bodySchema.safeParse(body);
  if (parsed.success) return { question: parsed.data.message };
  const issue = parsed.error.issues[0];
  return {
    problem:
      issue?.path[0] === 'message' ? issue.message : 'Send JSON like {"message": "your question"}',
  };
}

function toMessages(question: string): ChatMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: question },
  ];
}

interface ChatRouterOptions {
  chat: ChatFn;
  stream: ChatStreamFn;
}

export function chatRouter({ chat, stream }: ChatRouterOptions) {
  const router = Router();

  /** POST /api/chat: one question in, the whole answer out. */
  router.post('/', async (req, res) => {
    const read = readQuestion(req.body);
    if ('problem' in read) {
      res.status(400).json({ error: { message: read.problem } });
      return;
    }

    try {
      const result = await chat(toMessages(read.question));
      const body: ChatResponse = {
        answer: result.text,
        tokens: result.tokens,
        seconds: result.seconds,
        model: result.model,
      };
      res.json(body);
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error; // a real bug: the error handler answers 500
      sendOllamaError(res, error);
    }
  });

  /**
   * POST /api/chat/stream: one question in, the answer out piece by piece, one JSON line per
   * piece. Problems found before the answer starts are ordinary errors (400, 503, 502). Once
   * the first byte is sent the status can no longer change, so a later problem arrives as an
   * "error" line instead.
   */
  router.post('/stream', async (req, res) => {
    const read = readQuestion(req.body);
    if ('problem' in read) {
      res.status(400).json({ error: { message: read.problem } });
      return;
    }

    await streamEvents(res, (signal) => stream(toMessages(read.question), signal));
  });

  return router;
}
