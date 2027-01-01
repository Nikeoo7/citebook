import type { ChatStreamEvent } from '@citebook/shared';
import { runAgent } from '../agent/run.js';
import type { ChunkOptions } from '../documents/chunker.js';
import { ingestDocument } from '../documents/ingest.js';
import { createMemoryStore } from '../documents/store.js';
import type { EmbedFn, ToolChatFn } from '../llm/ollama.js';
import { findSources } from '../rag/find-sources.js';
import { buildAskMessages, NOT_FOUND_ANSWER } from '../rag/prompt.js';
import { ASK_SETTINGS } from '../rag/settings.js';
import type { ChatStreamFn } from '../routes/chat.js';
import { EVAL_CASES, EVAL_CHUNKING, EVAL_DOCUMENTS, TOOL_CASES } from './cases.js';
import { checkCitations, checkFact, checkToolUse, rankOfRightPassage } from './score.js';

export interface CaseResult {
  id: string;
  question: string;
  passed: boolean;
  /** What went wrong, in plain words. Empty when it passed. */
  problems: string[];
}

export interface Section {
  title: string;
  results: CaseResult[];
}

export interface EvalReport {
  sections: Section[];
}

export interface EvalDeps {
  /** The embedding model (real or pretend). */
  embed: EmbedFn;
  /** The chat model that writes answers. Leave out to skip the answer checks. */
  answer?: ChatStreamFn;
  /** The chat model that may use tools. Leave out to skip the tool checks. */
  agentChat?: ToolChatFn;
  chunk?: ChunkOptions;
}

/** Collects what a model writes into one piece of text. */
async function collectText(events: AsyncIterable<ChatStreamEvent>): Promise<string> {
  let text = '';
  for await (const event of events) if (event.type === 'token') text += event.text;
  return text.trim();
}

/**
 * Runs every eval and reports which cases pass. Each section is independent:
 * 1. Search: is the right passage found for each question, and is nothing found for the others?
 * 2. Answers: does the model's answer say the right thing, cite real sources, and refuse when it must?
 * 3. Tools: does the model ask for the right tool, or none?
 */
export async function runEval({
  embed,
  answer,
  agentChat,
  chunk = EVAL_CHUNKING,
}: EvalDeps): Promise<EvalReport> {
  const store = createMemoryStore({ maxDocuments: EVAL_DOCUMENTS.length });
  for (const document of EVAL_DOCUMENTS) {
    await store.add(await ingestDocument(document, embed, chunk));
  }
  const sections: Section[] = [];

  // 1. Search
  const search: CaseResult[] = [];
  for (const c of EVAL_CASES) {
    const [vector] = await embed([c.question]);
    const hits = await store.search(vector, ASK_SETTINGS.topK);
    const problems: string[] = [];
    if (c.kind === 'answerable') {
      const rank = rankOfRightPassage(hits, c);
      if (rank === null) problems.push('the right passage is not in the top results');
      else if (hits[rank - 1].score < ASK_SETTINGS.minScore) {
        problems.push(
          `the right passage is below the closeness cut-off (${hits[rank - 1].score.toFixed(2)})`,
        );
      }
    } else {
      const closest = hits[0];
      if (closest && closest.score >= ASK_SETTINGS.minScore) {
        problems.push(
          `a passage passes the cut-off (${closest.score.toFixed(2)}) although nothing answers this`,
        );
      }
    }
    search.push({ id: c.id, question: c.question, passed: problems.length === 0, problems });
  }
  sections.push({ title: 'Search finds the right passage', results: search });

  // 2. Answers: the same replies, marked twice. One score for the fact, one for the citations.
  if (answer) {
    const facts: CaseResult[] = [];
    const citations: CaseResult[] = [];
    for (const c of EVAL_CASES) {
      const sources = await findSources(c.question, store, embed);
      const text =
        sources.length === 0
          ? NOT_FOUND_ANSWER // the app answers this itself, without asking the model
          : await collectText(
              answer(buildAskMessages(c.question, sources), new AbortController().signal),
            );

      const fact = checkFact(c, text);
      facts.push({ id: c.id, question: c.question, passed: fact.passed, problems: fact.problems });

      // Citations only matter when the documents have the answer and the model tried to give it.
      if (c.kind === 'answerable' && fact.passed) {
        const cite = checkCitations(c, text, sources);
        citations.push({
          id: c.id,
          question: c.question,
          passed: cite.passed,
          problems: cite.problems,
        });
      }
    }
    sections.push({ title: 'Answers contain the right fact', results: facts });
    sections.push({
      title: 'Answers cite a real source (when the fact is right)',
      results: citations,
    });
  }

  // 3. Tools
  if (agentChat) {
    const results: CaseResult[] = [];
    for (const c of TOOL_CASES) {
      const used: string[] = [];
      for await (const event of runAgent({
        question: c.question,
        chat: agentChat,
        context: { store, embed, sources: [] },
        signal: new AbortController().signal,
      })) {
        if (event.type === 'tool') used.push(event.name);
      }
      const check = checkToolUse(c, used);
      results.push({
        id: c.id,
        question: c.question,
        passed: check.passed,
        problems: check.problems,
      });
    }
    sections.push({ title: 'The model picks the right tool', results });
  }

  return { sections };
}

/** How many cases of a section passed. */
export function summarize(section: Section) {
  const passed = section.results.filter((r) => r.passed).length;
  const total = section.results.length;
  return { passed, total, rate: total === 0 ? 1 : passed / total };
}

/** The report as plain text: one line per section, then every case that failed and why. */
export function formatReport(report: EvalReport): string {
  const lines: string[] = [];
  for (const section of report.sections) {
    const { passed, total, rate } = summarize(section);
    lines.push(`${section.title}: ${passed}/${total} passed (${Math.round(rate * 100)}%)`);
    for (const failed of section.results.filter((r) => !r.passed)) {
      lines.push(`  FAIL "${failed.question}"`);
      for (const problem of failed.problems) lines.push(`       - ${problem}`);
    }
  }
  return lines.join('\n');
}
