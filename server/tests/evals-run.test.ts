import { describe, expect, it } from 'vitest';
import { EVAL_CASES, TOOL_CASES } from '../src/evals/cases';
import { formatReport, runEval, summarize, type EvalReport } from '../src/evals/run';
import type { ToolChatFn } from '../src/llm/ollama';
import type { ChatStreamFn } from '../src/routes/chat';
import { answers, asks } from './helpers/agent';
import { fakeEmbedContentWords as fakeEmbed } from './helpers/fake-embed';

/** A good pretend model: it copies the first passage it is given and cites it. */
const copiesFirstPassage: ChatStreamFn = async function* (messages) {
  const user = messages[1].content;
  const match = /\[1\] \(from "[^"]*"\)\n([^\n]*)/.exec(user);
  yield { type: 'token', text: `${match?.[1] ?? ''} [1]` };
  yield { type: 'done', tokens: 1, seconds: 0, model: 'pretend' };
};

/** A careless pretend model: it answers from the passage but never cites. */
const neverCites: ChatStreamFn = async function* (messages) {
  const match = /\[1\] \(from "[^"]*"\)\n([^\n]*)/.exec(messages[1].content);
  yield { type: 'token', text: match?.[1] ?? '' };
  yield { type: 'done', tokens: 1, seconds: 0, model: 'pretend' };
};

/** A model that cites a passage that does not exist. */
const citesNothingReal: ChatStreamFn = async function* (messages) {
  const match = /\[1\] \(from "[^"]*"\)\n([^\n]*)/.exec(messages[1].content);
  yield { type: 'token', text: `${match?.[1] ?? ''} [9]` };
  yield { type: 'done', tokens: 1, seconds: 0, model: 'pretend' };
};

/** A model that makes things up: a fixed answer that has nothing to do with the passage. */
const makesThingsUp: ChatStreamFn = async function* () {
  yield { type: 'token', text: 'Probably around nine [1].' };
  yield { type: 'done', tokens: 1, seconds: 0, model: 'pretend' };
};

/** A good pretend agent: it picks the right tool for each kind of question. */
const picksRightTool: ToolChatFn = async (messages) => {
  if (messages.some((m) => m.role === 'tool')) return answers('Done [1].');
  const question = messages.find((m) => m.role === 'user')?.content ?? '';
  const wanted = TOOL_CASES.find((c) => c.question === question)?.expectTool;
  if (wanted === 'list_documents') return asks({ name: 'list_documents', arguments: {} });
  if (wanted === 'search_documents') {
    return asks({ name: 'search_documents', arguments: { query: question } });
  }
  return answers('You are welcome!');
};

/** A lazy pretend agent: it never uses a tool, like the tiny real model often does. */
const neverUsesTools: ToolChatFn = async () => answers('I will just answer.');

const section = (report: EvalReport, title: RegExp) => {
  const found = report.sections.find((s) => title.test(s.title));
  if (!found) throw new Error(`no section like ${title}`);
  return found;
};

describe('runEval with a pretend embedding model', () => {
  it('finds the right passage for every answerable question, and refuses the others', async () => {
    const report = await runEval({ embed: fakeEmbed });

    const search = section(report, /Search/);
    expect(search.results).toHaveLength(EVAL_CASES.length);
    expect(search.results.filter((r) => !r.passed)).toEqual([]); // the eval set must stay solvable
  });

  it('only runs the sections it has a model for', async () => {
    expect((await runEval({ embed: fakeEmbed })).sections).toHaveLength(1);
    expect(
      (await runEval({ embed: fakeEmbed, answer: copiesFirstPassage, agentChat: picksRightTool }))
        .sections,
    ).toHaveLength(4);
  });
});

describe('runEval: answers', () => {
  const answerable = EVAL_CASES.filter((c) => c.kind === 'answerable').length;

  it('passes a model that answers from the passage and cites it', async () => {
    const report = await runEval({ embed: fakeEmbed, answer: copiesFirstPassage });

    expect(section(report, /right fact/).results.filter((r) => !r.passed)).toEqual([]);
    expect(section(report, /cite/).results.filter((r) => !r.passed)).toEqual([]);
  });

  it('scores the fact and the citation apart: a model that never cites still gets the facts', async () => {
    const report = await runEval({ embed: fakeEmbed, answer: neverCites });

    expect(summarize(section(report, /right fact/)).passed).toBe(EVAL_CASES.length);
    const cites = section(report, /cite/);
    expect(cites.results).toHaveLength(answerable);
    expect(summarize(cites).passed).toBe(0);
    expect(cites.results[0].problems).toContain('it cites no source');
  });

  it('catches a model that cites a source that does not exist', async () => {
    const report = await runEval({ embed: fakeEmbed, answer: citesNothingReal });

    const first = section(report, /cite/).results[0];
    expect(first.passed).toBe(false);
    expect(first.problems.join()).toContain('does not exist: [9]');
  });

  it('catches a model that makes things up, and does not grade its citations', async () => {
    const report = await runEval({ embed: fakeEmbed, answer: makesThingsUp });

    const facts = section(report, /right fact/);
    const unanswerable = EVAL_CASES.length - answerable;
    expect(summarize(facts).passed).toBe(unanswerable); // only the ones the app refuses itself
    expect(facts.results[0].problems).toEqual(['the answer does not mention "sofa"']);
    expect(section(report, /cite/).results).toEqual([]);
  });
});

describe('runEval: tools', () => {
  it('passes a model that picks the right tool every time', async () => {
    const report = await runEval({ embed: fakeEmbed, agentChat: picksRightTool });

    expect(section(report, /tool/).results.filter((r) => !r.passed)).toEqual([]);
  });

  it('measures a model that never uses a tool: only the cases that need none pass', async () => {
    const report = await runEval({ embed: fakeEmbed, agentChat: neverUsesTools });

    const { passed, total } = summarize(section(report, /tool/));
    expect(total).toBe(TOOL_CASES.length);
    expect(passed).toBe(TOOL_CASES.filter((c) => c.expectTool === null).length);
  });
});

describe('formatReport', () => {
  it('shows a line per section with the score, then each failure with its reasons', async () => {
    const report = await runEval({ embed: fakeEmbed, agentChat: neverUsesTools });

    const text = formatReport(report);

    expect(text).toContain('Search finds the right passage: 12/12 passed (100%)');
    expect(text).toContain('The model picks the right tool: 2/7 passed (29%)');
    expect(text).toContain('FAIL "Which documents do I have?"');
    expect(text).toContain('- it did not use list_documents');
  });
});

describe('summarize', () => {
  it('counts an empty section as fully passed, not as a division by zero', () => {
    expect(summarize({ title: 't', results: [] })).toEqual({ passed: 0, total: 0, rate: 1 });
  });
});
