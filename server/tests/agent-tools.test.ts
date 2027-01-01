import type { Source } from '@citebook/shared';
import { describe, expect, it } from 'vitest';
import { runTool, TOOL_DEFINITIONS, type ToolContext } from '../src/agent/tools';
import { ingestDocument } from '../src/documents/ingest';
import { createMemoryStore } from '../src/documents/store';
import { fakeEmbed } from './helpers/fake-embed';

async function context(withDocument = true): Promise<ToolContext> {
  const store = createMemoryStore();
  if (withDocument) {
    await store.add(
      await ingestDocument(
        { title: 'Pets', text: 'Cats sleep on the sofa all day. Dogs chase balls in the park.' },
        fakeEmbed,
        { maxChars: 40, overlap: 0 },
      ),
    );
  }
  return { store, embed: fakeEmbed, sources: [] as Source[] };
}

describe('TOOL_DEFINITIONS', () => {
  it('describes two read-only tools, and none that changes documents', () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.function.name)).toEqual([
      'search_documents',
      'list_documents',
    ]);
  });

  it('asks the model for a "query" when searching', () => {
    const search = TOOL_DEFINITIONS[0].function.parameters as { required: string[] };
    expect(search.required).toEqual(['query']);
  });
});

describe('runTool: search_documents', () => {
  it('finds the close passage, numbers it, and remembers it as a source', async () => {
    const ctx = await context();

    const outcome = await runTool('search_documents', { query: 'where do cats sleep' }, ctx);

    expect(outcome.summary).toBe('Found 1 passage');
    expect(outcome.content).toBe('[1] (from "Pets")\nCats sleep on the sofa all day.');
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0]).toMatchObject({ number: 1, documentTitle: 'Pets', chunkIndex: 0 });
  });

  it('keeps the same number for a passage found again, and continues from there for new ones', async () => {
    const ctx = await context();

    await runTool('search_documents', { query: 'where do cats sleep' }, ctx);
    const again = await runTool('search_documents', { query: 'cats sleep sofa' }, ctx);
    const dogs = await runTool('search_documents', { query: 'dogs chase balls' }, ctx);

    expect(again.content).toContain('[1] (from "Pets")');
    expect(dogs.content).toContain('[2] (from "Pets")\nDogs chase balls in the park.');
    expect(ctx.sources.map((s) => s.number)).toEqual([1, 2]);
  });

  it('says it found nothing, and adds no source, when nothing is close enough', async () => {
    const ctx = await context();

    const outcome = await runTool('search_documents', { query: 'how tall is mount everest' }, ctx);

    expect(outcome).toEqual({
      content: 'No passage matched that search.',
      summary: 'Found nothing',
    });
    expect(ctx.sources).toEqual([]);
  });

  it.each([
    ['no query', {}],
    ['an empty query', { query: '   ' }],
    ['a query that is not text', { query: 42 }],
    ['a query that is too long', { query: 'x'.repeat(501) }],
  ])('explains what is missing, without failing, for %s', async (_name, args) => {
    const ctx = await context();

    const outcome = await runTool('search_documents', args, ctx);

    expect(outcome.content).toContain('needs a "query"');
    expect(outcome.summary).toBe('Missing query');
  });
});

describe('runTool: list_documents', () => {
  it('lists titles and sizes', async () => {
    const outcome = await runTool('list_documents', {}, await context());

    expect(outcome.content).toBe('Documents:\n- "Pets" (2 passages)');
    expect(outcome.summary).toBe('1 document');
  });

  it('says there are no documents when none were added', async () => {
    const outcome = await runTool('list_documents', {}, await context(false));

    expect(outcome).toEqual({ content: 'There are no documents yet.', summary: 'No documents' });
  });
});

describe('runTool: a tool that does not exist', () => {
  it('tells the model which tools there are, instead of failing', async () => {
    const outcome = await runTool('delete_everything', {}, await context());

    expect(outcome.summary).toBe('Unknown tool');
    expect(outcome.content).toContain('search_documents, list_documents');
  });
});
