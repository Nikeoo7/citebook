import {
  MAX_MESSAGE_LENGTH,
  MODELS,
  encodeEvent,
  type ChatMessage,
  type ChatResponse,
  type ChatStreamEvent,
} from '@citebook/shared';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { OllamaError, type ChatResult } from '../llm/ollama.js';
import { SYSTEM_PROMPT } from '../llm/prompts.js';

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
function readQuestion(body: unknown): { question: string } | { problem: string } {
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

/**
 * Says what is wrong in words a person can act on. The technical detail goes to the log only.
 */
function explain(error: OllamaError): { status: number; message: string } {
  console.error(`Ollama problem (${error.kind}): ${error.message}`);
  if (error.kind === 'not-running') {
    return {
      status: 503,
      message: 'Ollama is not running. Open the Ollama app, or run: ollama serve',
    };
  }
  if (error.kind === 'model-missing') {
    return {
      status: 503,
      message: `The model ${MODELS.chat} is not downloaded. Run: ollama pull ${MODELS.chat}`,
    };
  }
  return { status: 502, message: 'The model could not answer. Please try again.' };
}

function sendError(res: Response, error: OllamaError) {
  const { status, message } = explain(error);
  res.status(status).json({ error: { message } });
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
      sendError(res, error);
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

    // "close" fires when the connection ends. If the answer was not finished by then, the
    // browser left early (Stop, a closed tab), so tell the model to stop writing.
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });

    const iterator = stream(toMessages(read.question), controller.signal)[Symbol.asyncIterator]();
    try {
      // Wait for the first piece before sending anything, so an early problem can still be a 503.
      let step = await iterator.next();
      if (controller.signal.aborted) return;

      res.status(200).set({
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no', // tells proxies such as nginx not to hold the pieces back
      });
      res.flushHeaders();

      while (!step.done) {
        res.write(encodeEvent(step.value));
        step = await iterator.next();
      }
      res.end();
    } catch (error) {
      if (!res.headersSent) {
        if (!(error instanceof OllamaError)) throw error; // a real bug: the error handler answers 500
        sendError(res, error);
        return;
      }
      // The answer had started. All we can do is end it with an "error" line.
      const message =
        error instanceof OllamaError ? explain(error).message : 'Something went wrong.';
      if (!(error instanceof OllamaError)) console.error(error);
      res.write(encodeEvent({ type: 'error', message }));
      res.end();
    } finally {
      await iterator.return?.(); // lets the stream hang up on the model if it is still open
    }
  });

  return router;
}
