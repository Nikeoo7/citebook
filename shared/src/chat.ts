/** Who wrote a message in a conversation with a model. */
export type ChatRole = 'system' | 'user' | 'assistant';

/**
 * One message in a conversation.
 * - system: standing instructions for the model ("you are a careful assistant...")
 * - user: what the person typed
 * - assistant: what the model answered earlier
 */
export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/** The longest question the app accepts. A small model has a small desk (context window). */
export const MAX_MESSAGE_LENGTH = 2000;

/** The body of POST /api/chat. */
export interface ChatRequest {
  message: string;
}

/** The answer of POST /api/chat. */
export interface ChatResponse {
  answer: string;
  /** How many tokens (small pieces of words) the model wrote. */
  tokens: number;
  /** How long the whole answer took. */
  seconds: number;
  /** Which model wrote it. */
  model: string;
}
