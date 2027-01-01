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
 * Checks one answer. The exact words cannot be predicted, so the checks look at what MUST be true:
 *
 * A question with an answer in the documents:
 *   - the reply is not a refusal
 *   - it contains the key phrase (for example "six hours")
 *   - it cites at least one source, and every citation points at a real source
 *   - a cited passage really contains the phrase (the answer is grounded, not invented)
 *
 * A question the documents cannot answer:
 *   - the reply says it could not find it
 */
export function checkAnswer(expected: EvalCase, answer: string, sources: Source[]): CheckResult {
  const refused = has(answer, NOT_FOUND_ANSWER.replace(/\.$/, ''));

  if (expected.kind === 'unanswerable') {
    return result(refused ? [] : ['it answered instead of saying it could not find it']);
  }

  const problems: string[] = [];
  if (refused) problems.push('it said it could not find the answer, but the documents have it');
  if (!has(answer, expected.phrase))
    problems.push(`the answer does not mention "${expected.phrase}"`);

  const cited = citationsIn(answer);
  if (!refused) {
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
  }
  return result(problems);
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
