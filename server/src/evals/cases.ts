import type { ChunkOptions } from '../documents/chunker.js';

/**
 * The evals: a small set of documents, and questions whose right answer is known in advance.
 * The documents are made up on purpose, so a model cannot answer from its own memory: if it gets
 * "six hours of sun" right, it read the passage.
 */
export const EVAL_DOCUMENTS = [
  {
    title: 'Pets',
    text:
      'Cats sleep on the sofa all day. ' +
      'Dogs chase balls in the park. ' +
      'Goldfish live in a bowl near the window.',
  },
  {
    title: 'Garden',
    text:
      'Tomatoes need six hours of sun. ' +
      'Water the basil every morning. ' +
      'Compost turns kitchen scraps into soil.',
  },
  {
    title: 'Bakery',
    text:
      'Bread dough rises for two hours. ' +
      'Heat the oven to 220 degrees. ' +
      'A sourdough starter is made of flour and water.',
  },
];

/** Small chunks: each sentence becomes its own chunk, so ranking between chunks really matters. */
export const EVAL_CHUNKING: ChunkOptions = { maxChars: 50, overlap: 0 };

/** A question the documents can answer. */
export interface AnswerableCase {
  id: string;
  kind: 'answerable';
  question: string;
  /** The document that holds the answer. */
  document: string;
  /** A phrase that must be in the right passage, and in a good answer. */
  phrase: string;
}

/** A question the documents cannot answer. The right reply is "I could not find that". */
export interface UnanswerableCase {
  id: string;
  kind: 'unanswerable';
  question: string;
}

export type EvalCase = AnswerableCase | UnanswerableCase;

export const EVAL_CASES: EvalCase[] = [
  {
    id: 'cats',
    kind: 'answerable',
    question: 'Where do cats sleep?',
    document: 'Pets',
    phrase: 'sofa',
  },
  {
    id: 'dogs',
    kind: 'answerable',
    question: 'What do dogs chase in the park?',
    document: 'Pets',
    phrase: 'balls',
  },
  {
    id: 'fish',
    kind: 'answerable',
    question: 'Where do goldfish live?',
    document: 'Pets',
    phrase: 'bowl',
  },
  {
    id: 'sun',
    kind: 'answerable',
    question: 'How much sun do tomatoes need?',
    document: 'Garden',
    phrase: 'six hours',
  },
  {
    id: 'basil',
    kind: 'answerable',
    question: 'When should I water the basil?',
    document: 'Garden',
    phrase: 'every morning',
  },
  {
    id: 'compost',
    kind: 'answerable',
    question: 'What does compost turn scraps into?',
    document: 'Garden',
    phrase: 'soil',
  },
  {
    id: 'dough',
    kind: 'answerable',
    question: 'How long does bread dough rise?',
    document: 'Bakery',
    phrase: 'two hours',
  },
  {
    id: 'oven',
    kind: 'answerable',
    question: 'How hot should the oven be?',
    document: 'Bakery',
    phrase: '220',
  },
  {
    id: 'starter',
    kind: 'answerable',
    question: 'What is a sourdough starter made of?',
    document: 'Bakery',
    phrase: 'flour and water',
  },
  { id: 'moon', kind: 'unanswerable', question: 'How far is the moon from Earth?' },
  { id: 'painter', kind: 'unanswerable', question: 'Who painted the Mona Lisa?' },
  { id: 'france', kind: 'unanswerable', question: 'What is the capital of France?' },
];

/** What the model should do with a question when it may use tools. */
export interface ToolCase {
  id: string;
  question: string;
  /** The tool it should ask for, or null when it should just answer. */
  expectTool: 'search_documents' | 'list_documents' | null;
}

export const TOOL_CASES: ToolCase[] = [
  { id: 'greeting', question: 'hi', expectTool: null },
  { id: 'thanks', question: 'Thank you, that was helpful!', expectTool: null },
  { id: 'which-documents', question: 'Which documents do I have?', expectTool: 'list_documents' },
  { id: 'list-mine', question: 'List my documents', expectTool: 'list_documents' },
  { id: 'search-cats', question: 'Where do cats sleep?', expectTool: 'search_documents' },
  { id: 'search-oven', question: 'How hot should the oven be?', expectTool: 'search_documents' },
  {
    id: 'search-unknown',
    question: 'How far is the moon from Earth?',
    expectTool: 'search_documents',
  },
];
