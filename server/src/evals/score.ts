import type { SearchHit, Source } from '@citebook/shared';
import { NOT_FOUND_ANSWER } from '../rag/prompt.js';
import type { AnswerableCase, EvalCase, ToolCase } from './cases.js';

/** What a check found. `problems` says, in plain words, what was wrong. */
export interface CheckResult {
  passed: boolean;
  problems: string[];
}

const result = (problems: string[]): CheckResult => ({ passed: problems.length === 0, problems });

const has = (text: string, phrase: string) => text.toLowerCase().includes(phrase.toLowerCase());

/**
 * Where the right passage ranks in the search results: 1 means it came first. Null means it is
 * not in the results at all. "Right" means: from the right document, and holding the phrase.
 */
export function rankOfRightPassage(hits: SearchHit[], expected: AnswerableCase): number | null {
  const index = hits.findIndex(
    (hit) => hit.documentTitle === expected.document && has(hit.chunk.text, expected.phrase),
  );
  return index === -1 ? null : index + 1;
}

/** Every [n] written in the answer, including numbers that point at nothing. */
export function citationsIn(answer: string): number[] {
  return [...answer.matchAll(/\[(\d{1,3})\]/g)].map((match) => Number(match[1]));
}

/**
 * Did the reply say the right thing? Kept apart from the citation checks, because a small model
 * can get the fact right and still forget to cite.
 *
 * A question with an answer in the documents: the reply is not a refusal, and it contains the
 * key phrase (for example "six hours").
 * A question the documents cannot answer: the reply says it could not find it.
 */
export function checkFact(expected: EvalCase, answer: string): CheckResult {
  const refused = has(answer, NOT_FOUND_ANSWER.replace(/\.$/, ''));

  if (expected.kind === 'unanswerable') {
    return result(refused ? [] : ['it answered instead of saying it could not find it']);
  }

  const problems: string[] = [];
  if (refused) problems.push('it said it could not find the answer, but the documents have it');
  else if (!has(answer, expected.phrase)) {
    problems.push(`the answer does not mention "${expected.phrase}"`);
  }
  return result(problems);
}

/**
 * Did the reply point at where it got the answer? For a question with an answer:
 * it cites at least one source, every citation points at a real source, and a cited passage
 * really contains the phrase (so the answer is grounded, not invented and then decorated).
 */
export function checkCitations(
  expected: AnswerableCase,
  answer: string,
  sources: Source[],
): CheckResult {
  const cited = citationsIn(answer);
  const problems: string[] = [];

  if (cited.length === 0) problems.push('it cites no source');
  const known = new Set(sources.map((source) => source.number));
  const invented = cited.filter((n) => !known.has(n));
  if (invented.length > 0) {
    problems.push(
      `it cites a source that does not exist: ${invented.map((n) => `[${n}]`).join(' ')}`,
    );
  }
  const grounded = sources.some((s) => cited.includes(s.number) && has(s.text, expected.phrase));
  if (cited.length > 0 && invented.length === 0 && !grounded) {
    problems.push(`none of the cited passages contains "${expected.phrase}"`);
  }
  return result(problems);
}

/** Both checks together: the right fact, and (when the documents have the answer) a real citation. */
export function checkAnswer(expected: EvalCase, answer: string, sources: Source[]): CheckResult {
  const fact = checkFact(expected, answer);
  if (expected.kind === 'unanswerable') return fact;
  const refused = has(answer, NOT_FOUND_ANSWER.replace(/\.$/, ''));
  const citations = refused ? result([]) : checkCitations(expected, answer, sources);
  return result([...fact.problems, ...citations.problems]);
}

/** Checks which tools the model asked for against which one it should have asked for. */
export function checkToolUse(expected: ToolCase, toolsUsed: string[]): CheckResult {
  if (expected.expectTool === null) {
    return result(
      toolsUsed.length === 0 ? [] : [`it used ${toolsUsed.join(', ')} but needed no tool`],
    );
  }
  if (toolsUsed.length === 0) return result([`it did not use ${expected.expectTool}`]);
  return result(
    toolsUsed.includes(expected.expectTool)
      ? []
      : [`it used ${toolsUsed.join(', ')} instead of ${expected.expectTool}`],
  );
}
