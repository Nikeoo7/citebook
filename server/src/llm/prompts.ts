/**
 * The standing instructions sent with every question (the "system" message). A small model follows
 * short, plain instructions best, so this stays short. Step 6 replaces it with one that says
 * "answer only from the passages below".
 */
export const SYSTEM_PROMPT =
  'You are Citebook, a helpful assistant. Answer in at most three short sentences. ' +
  'If you are not sure, say that you are not sure instead of guessing.';
