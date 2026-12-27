/** How the chat model is asked to write. One place, so the whole-answer and the streaming route agree. */
export const CHAT_SETTINGS = {
  // Low = steady, repeatable answers. A question about documents should not be creative.
  temperature: 0.2,
  // A safety stop. About 300 tokens is a few short paragraphs.
  maxTokens: 300,
} as const;
