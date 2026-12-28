import {
  DEFAULT_SEARCH_LIMIT,
  MAX_QUERY_LENGTH,
  MAX_SEARCH_LIMIT,
  type SearchResponse,
} from '@citebook/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { DocumentStore } from '../documents/store.js';
import { explainOllamaError } from '../llm/explain.js';
import { OllamaError, type EmbedFn } from '../llm/ollama.js';

const bodySchema = z.object({
  query: z
    .string({ error: 'Type something to search for' })
    .trim()
    .min(1, 'Type something to search for')
    .max(MAX_QUERY_LENGTH, `Keep the search under ${MAX_QUERY_LENGTH} characters`),
  limit: z
    .number({ error: `limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}` })
    .int(`limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}`)
    .min(1, `limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}`)
    .max(MAX_SEARCH_LIMIT, `limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}`)
    .optional(),
});

interface SearchRouterOptions {
  store: DocumentStore;
  embed: EmbedFn;
}

/**
 * POST /api/search: finds the chunks whose meaning is closest to the search text. The search
 * text is turned into a vector by the same model that embedded the chunks, and the store
 * returns the nearest chunks.
 */
export function searchRouter({ store, embed }: SearchRouterOptions) {
  const router = Router();

  router.post('/', async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const known = issue?.path[0] === 'query' || issue?.path[0] === 'limit';
      res.status(400).json({
        error: {
          message: known ? issue.message : 'Send JSON like {"query": "what you want to find"}',
        },
      });
      return;
    }
    const { query, limit = DEFAULT_SEARCH_LIMIT } = parsed.data;

    try {
      const [vector] = await embed([query]);
      const body: SearchResponse = { query, hits: await store.search(vector, limit) };
      res.json(body);
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error; // a real bug: the error handler answers 500
      const { status, message } = explainOllamaError(error);
      res.status(status).json({ error: { message } });
    }
  });

  return router;
}
