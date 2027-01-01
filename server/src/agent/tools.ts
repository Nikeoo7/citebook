import { MAX_QUERY_LENGTH, type Source } from '@citebook/shared';
import { z } from 'zod';
import type { DocumentStore } from '../documents/store.js';
import type { EmbedFn, ToolDefinition } from '../llm/ollama.js';
import { ASK_SETTINGS } from '../rag/settings.js';

/**
 * The tools the model may ask for. Both only READ. There is no tool that adds or deletes a
 * document: a small model makes mistakes, so it is never given power to change anything.
 */
export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_documents',
      description:
        "Search the person's documents for passages about a topic. Use it before answering any question about what the documents say.",
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'What to look for, in a few words' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_documents',
      description: 'List the titles of the documents that have been added.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

/** What running a tool gives back: the text for the model, and a short line for the screen. */
export interface ToolOutcome {
  /** Goes back to the model as the tool's answer. */
  content: string;
  /** Shown on screen next to the tool's name. */
  summary: string;
}

/** What tools may use. `sources` fills up as searches find passages (numbers never repeat). */
export interface ToolContext {
  store: DocumentStore;
  embed: EmbedFn;
  sources: Source[];
}

const searchArguments = z.object({
  query: z.string().trim().min(1).max(MAX_QUERY_LENGTH),
});

const names = TOOL_DEFINITIONS.map((tool) => tool.function.name);

/**
 * Runs one tool the model asked for. The model's words are untrusted input: an unknown tool or
 * wrong arguments do not crash anything, they become a message the model can read and try again.
 * Only real problems with Ollama or the database throw.
 */
export async function runTool(
  name: string,
  args: Record<string, unknown>,
  { store, embed, sources }: ToolContext,
): Promise<ToolOutcome> {
  if (name === 'list_documents') {
    const documents = await store.list();
    if (documents.length === 0) {
      return { content: 'There are no documents yet.', summary: 'No documents' };
    }
    const lines = documents.map((d) => `- "${d.title}" (${d.chunkCount} passages)`);
    return {
      content: `Documents:\n${lines.join('\n')}`,
      summary: `${documents.length} document${documents.length === 1 ? '' : 's'}`,
    };
  }

  if (name === 'search_documents') {
    const parsed = searchArguments.safeParse(args);
    if (!parsed.success) {
      return {
        content: 'search_documents needs a "query": a few words to look for.',
        summary: 'Missing query',
      };
    }

    const [vector] = await embed([parsed.data.query]);
    const hits = (await store.search(vector, ASK_SETTINGS.topK)).filter(
      (hit) => hit.score >= ASK_SETTINGS.minScore,
    );
    if (hits.length === 0) {
      return { content: 'No passage matched that search.', summary: 'Found nothing' };
    }

    const lines = hits.map((hit) => {
      // The same passage found twice keeps its number, so [1] always means the same passage.
      let source = sources.find(
        (s) => s.documentId === hit.documentId && s.chunkIndex === hit.chunk.index,
      );
      if (!source) {
        source = {
          number: sources.length + 1,
          documentId: hit.documentId,
          documentTitle: hit.documentTitle,
          chunkIndex: hit.chunk.index,
          text: hit.chunk.text,
          score: hit.score,
        };
        sources.push(source);
      }
      return `[${source.number}] (from "${source.documentTitle}")\n${source.text}`;
    });
    return {
      content: lines.join('\n\n'),
      summary: `Found ${hits.length} passage${hits.length === 1 ? '' : 's'}`,
    };
  }

  return {
    content: `There is no tool called "${name}". The tools are: ${names.join(', ')}.`,
    summary: 'Unknown tool',
  };
}
