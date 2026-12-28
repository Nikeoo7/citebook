import {
  MAX_DOCUMENT_CHARS,
  MAX_DOCUMENTS,
  MAX_TITLE_LENGTH,
  type DocumentDetailResponse,
  type DocumentListResponse,
  type DocumentResponse,
  type DocumentSummary,
} from '@citebook/shared';
import { Router } from 'express';
import { z } from 'zod';
import { type ChunkOptions } from '../documents/chunker.js';
import { ingestDocument } from '../documents/ingest.js';
import { DocumentLimitError, type DocumentStore, type StoredDocument } from '../documents/store.js';
import { explainOllamaError } from '../llm/explain.js';
import { OllamaError, type EmbedFn } from '../llm/ollama.js';

const bodySchema = z.object({
  title: z
    .string({ error: 'Give the document a title' })
    .trim()
    .min(1, 'Give the document a title')
    .max(MAX_TITLE_LENGTH, `Keep the title under ${MAX_TITLE_LENGTH} characters`),
  text: z
    .string({ error: 'Add some text first' })
    .max(
      MAX_DOCUMENT_CHARS,
      `Keep a document under ${MAX_DOCUMENT_CHARS.toLocaleString('en-US')} characters`,
    )
    .refine((text) => text.trim().length > 0, 'Add some text first'),
});

/** What the list shows about a document: everything except the text itself. */
function toSummary(document: StoredDocument): DocumentSummary {
  return {
    id: document.id,
    title: document.title,
    chars: document.text.length,
    chunkCount: document.chunks.length,
    createdAt: document.createdAt,
  };
}

const notFound = { error: { message: 'Document not found' } };

interface DocumentsRouterOptions {
  store: DocumentStore;
  /** Turns chunks into vectors. Tests pass a pretend one. */
  embed: EmbedFn;
  /** How to cut documents. Tests pass small sizes to get many chunks from a short text. */
  chunk?: ChunkOptions;
}

const limitReached = {
  error: { message: `You can keep up to ${MAX_DOCUMENTS} documents. Delete one first.` },
};

export function documentsRouter({ store, embed, chunk }: DocumentsRouterOptions) {
  const router = Router();

  /** GET /api/documents: every document, without its text. */
  router.get('/', async (_req, res) => {
    const body: DocumentListResponse = { documents: (await store.list()).map(toSummary) };
    res.json(body);
  });

  /** POST /api/documents: add a document. It is split into chunks and embedded straight away. */
  router.post('/', async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const known = issue?.path[0] === 'title' || issue?.path[0] === 'text';
      res.status(400).json({
        error: {
          message: known ? issue.message : 'Send JSON like {"title": "...", "text": "..."}',
        },
      });
      return;
    }

    try {
      // Check the limit first, so we do not spend time embedding a document we would refuse.
      if ((await store.list()).length >= MAX_DOCUMENTS) {
        res.status(409).json(limitReached);
        return;
      }
      const ready = await ingestDocument(parsed.data, embed, chunk);
      const document = await store.add(ready);
      const body: DocumentResponse = { document: toSummary(document) };
      res.status(201).json(body);
    } catch (error) {
      if (error instanceof DocumentLimitError) {
        res.status(409).json(limitReached);
        return;
      }
      if (!(error instanceof OllamaError)) throw error; // a real bug: the error handler answers 500
      const { status, message } = explainOllamaError(error);
      res.status(status).json({ error: { message } });
    }
  });

  /** GET /api/documents/:id: one document with all of its chunks. */
  router.get('/:id', async (req, res) => {
    const document = await store.get(req.params.id);
    if (!document) {
      res.status(404).json(notFound);
      return;
    }
    const body: DocumentDetailResponse = { document: toSummary(document), chunks: document.chunks };
    res.json(body);
  });

  /** DELETE /api/documents/:id: remove a document and its chunks. */
  router.delete('/:id', async (req, res) => {
    if (!(await store.remove(req.params.id))) {
      res.status(404).json(notFound);
      return;
    }
    res.status(204).end();
  });

  return router;
}
