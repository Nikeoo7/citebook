import type { SearchHit, Source } from '@citebook/shared';
import { describe, expect, it } from 'vitest';
import type { AnswerableCase, ToolCase, UnanswerableCase } from '../src/evals/cases';
import {
  checkAnswer,
  checkCitations,
  checkFact,
  checkToolUse,
  citationsIn,
  rankOfRightPassage,
} from '../src/evals/score';
import { NOT_FOUND_ANSWER } from '../src/rag/prompt';

const sun: AnswerableCase = {
  id: 'sun',
  kind: 'answerable',
  question: 'How much sun do tomatoes need?',
  document: 'Garden',
  phrase: 'six hours',
};
const unknown: UnanswerableCase = { id: 'x', kind: 'unanswerable', question: 'Capital of France?' };

const source = (number: number, text: string): Source => ({
  number,
  documentId: 'd',
  documentTitle: 'Garden',
  chunkIndex: number - 1,
  text,
  score: 0.5,
});
const sources = [
  source(1, 'Water the basil every morning.'),
  source(2, 'Tomatoes need six hours of sun.'),
];

const hit = (title: string, text: string): SearchHit => ({
  score: 0.5,
  documentId: title,
  documentTitle: title,
  chunk: { index: 0, text, start: 0, end: text.length },
});

describe('rankOfRightPassage', () => {
  it('gives the place of the right passage, counting from 1', () => {
    const hits = [hit('Pets', 'Cats sleep.'), hit('Garden', 'Tomatoes need six hours of sun.')];
    expect(rankOfRightPassage(hits, sun)).toBe(2);
  });

  it('needs the right document AND the phrase', () => {
    const hits = [hit('Pets', 'six hours of sleep'), hit('Garden', 'Water the basil.')];
    expect(rankOfRightPassage(hits, sun)).toBeNull();
  });

  it('ignores upper and lower case', () => {
    expect(rankOfRightPassage([hit('Garden', 'SIX HOURS of sun')], sun)).toBe(1);
  });
});

describe('citationsIn', () => {
  it('lists every [n], including repeats and numbers that point at nothing', () => {
    expect(citationsIn('A [2]. B [2] [9].')).toEqual([2, 2, 9]);
  });

  it('ignores brackets that are not citations', () => {
    expect(citationsIn('a[b] [x] [1 2] []')).toEqual([]);
  });
});

describe('checkAnswer: a question the documents can answer', () => {
  it('passes an answer with the phrase and a citation to the passage that holds it', () => {
    expect(checkAnswer(sun, 'Tomatoes need six hours of sun [2].', sources)).toEqual({
      passed: true,
      problems: [],
    });
  });

  it('fails a refusal', () => {
    const check = checkAnswer(sun, NOT_FOUND_ANSWER, sources);
    expect(check.passed).toBe(false);
    expect(check.problems.join()).toContain('documents have it');
  });

  it('fails an answer that does not say the phrase', () => {
    const check = checkAnswer(sun, 'Quite a lot of sun [2].', sources);
    expect(check.problems).toContain('the answer does not mention "six hours"');
  });

  it('fails an answer that cites nothing', () => {
    const check = checkAnswer(sun, 'Tomatoes need six hours of sun.', sources);
    expect(check.problems).toContain('it cites no source');
  });

  it('fails a citation of a source that does not exist', () => {
    const check = checkAnswer(sun, 'Tomatoes need six hours of sun [7].', sources);
    expect(check.problems.join()).toContain('does not exist: [7]');
  });

  it('fails an answer whose cited passage does not hold the answer (made up, then decorated)', () => {
    const check = checkAnswer(sun, 'Tomatoes need six hours of sun [1].', sources);
    expect(check.problems.join()).toContain('none of the cited passages contains "six hours"');
  });

  it('passes when it cites the right passage among others', () => {
    expect(checkAnswer(sun, 'Water basil [1]. Tomatoes need six hours [2].', sources).passed).toBe(
      true,
    );
  });
});

describe('checkAnswer: a question the documents cannot answer', () => {
  it('passes "I could not find that"', () => {
    expect(checkAnswer(unknown, NOT_FOUND_ANSWER, []).passed).toBe(true);
  });

  it('passes the same sentence without the final full stop, in any case', () => {
    expect(checkAnswer(unknown, 'i could not find that in your documents', []).passed).toBe(true);
  });

  it('fails an answer that makes something up', () => {
    const check = checkAnswer(unknown, 'Paris [1].', []);
    expect(check.passed).toBe(false);
    expect(check.problems).toEqual(['it answered instead of saying it could not find it']);
  });
});

describe('checkFact and checkCitations, apart', () => {
  it('a right fact without a citation passes the first and fails the second', () => {
    const answer = 'Tomatoes need six hours of sun.';

    expect(checkFact(sun, answer).passed).toBe(true);
    expect(checkCitations(sun, answer, sources).problems).toEqual(['it cites no source']);
  });

  it('a wrong fact fails the first, whatever it cites', () => {
    expect(checkFact(sun, 'A lot of sun [2].').problems).toEqual([
      'the answer does not mention "six hours"',
    ]);
  });

  it('does not add "does not mention" to a refusal: one reason is enough', () => {
    expect(checkFact(sun, NOT_FOUND_ANSWER).problems).toEqual([
      'it said it could not find the answer, but the documents have it',
    ]);
  });
});

describe('checkToolUse', () => {
  const search: ToolCase = { id: 's', question: 'q', expectTool: 'search_documents' };
  const none: ToolCase = { id: 'n', question: 'hi', expectTool: null };

  it('passes the tool that was expected', () => {
    expect(checkToolUse(search, ['search_documents']).passed).toBe(true);
    expect(checkToolUse(search, ['list_documents', 'search_documents']).passed).toBe(true);
  });

  it('passes no tool when none was needed', () => {
    expect(checkToolUse(none, []).passed).toBe(true);
  });

  it('fails when the tool was skipped, or the wrong one was used', () => {
    expect(checkToolUse(search, []).problems).toEqual(['it did not use search_documents']);
    expect(checkToolUse(search, ['list_documents']).problems).toEqual([
      'it used list_documents instead of search_documents',
    ]);
  });

  it('fails a tool call that was not needed', () => {
    expect(checkToolUse(none, ['search_documents']).problems).toEqual([
      'it used search_documents but needed no tool',
    ]);
  });
});
