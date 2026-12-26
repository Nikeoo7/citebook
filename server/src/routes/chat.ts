import { MAX_MESSAGE_LENGTH, MODELS, type ChatMessage, type ChatResponse } from '@citebook/shared';
import { Router } from 'express';
import { z } from 'zod';
import { OllamaError, type ChatResult } from '../llm/ollama.js';
import { SYSTEM_PROMPT } from '../llm/prompts.js';

/** Sends a conversation to the model. The app passes the real one; tests pass a pretend one. */
export type ChatFn = (messages: ChatMessage[]) => Promise<ChatResult>;

const bodySchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Type a question first')
    .max(MAX_MESSAGE_LENGTH, `Keep the question under ${MAX_MESSAGE_LENGTH} characters`),
});

/** POST /api/chat: one question in, one answer out. */
export function chatRouter(chat: ChatFn) {
  const router = Router();

  router.post('/', async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message =
        issue?.path[0] === 'message'
          ? issue.message
          : 'Send JSON like {"message": "your question"}';
      res.status(400).json({ error: { message } });
      return;
    }

    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: parsed.data.message },
    ];

    try {
      const result = await chat(messages);
      const body: ChatResponse = {
        answer: result.text,
        tokens: result.tokens,
        seconds: result.seconds,
        model: result.model,
      };
      res.json(body);
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error; // a real bug: the error handler answers 500

      // Say what is wrong in words a person can act on. The technical detail goes to the log only.
      console.error(`Ollama problem (${error.kind}): ${error.message}`);
      if (error.kind === 'not-running') {
        res.status(503).json({
          error: { message: 'Ollama is not running. Open the Ollama app, or run: ollama serve' },
        });
      } else if (error.kind === 'model-missing') {
        res.status(503).json({
          error: {
            message: `The model ${MODELS.chat} is not downloaded. Run: ollama pull ${MODELS.chat}`,
          },
        });
      } else {
        res
          .status(502)
          .json({ error: { message: 'The model could not answer. Please try again.' } });
      }
    }
  });

  return router;
}
