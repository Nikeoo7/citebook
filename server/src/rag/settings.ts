/** How the app picks passages for a question. One place, so the route and the tests agree. */
export const ASK_SETTINGS = {
  // How many passages the model gets. More passages give more to work with, but a small model
  // has a small desk (context window), and extra passages can distract it.
  topK: 4,
  // A passage closer than this to the question counts as "about the same thing". Search always
  // returns something, even for a question about the moon in a document about cats, so without
  // a cut-off the model would be handed unrelated text and try to make it fit. This is a
  // starting point for all-minilm: look at the closeness numbers on screen and adjust.
  minScore: 0.25,
} as const;
