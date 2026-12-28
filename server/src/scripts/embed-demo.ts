/**
 * Shows what an embedding is, with the real embedding model.
 *
 *   npm run embed-demo
 *
 * It turns a few sentences into vectors (lists of numbers), compares them, and ranks them against
 * a search text. Sentences with similar meaning should be close, even with different words.
 */
import { EMBEDDING_DIMENSIONS, MODELS, describeOllama } from '@citebook/shared';
import { env } from '../config/env.js';
import { checkOllama, embed } from '../llm/ollama.js';
import { cosineSimilarity } from '../search/vectors.js';

const status = await checkOllama(env.OLLAMA_URL);
if (!status.running || status.missing.includes(MODELS.embed)) {
  console.error(describeOllama(status));
  process.exit(1);
}

const sentences = [
  'A kitten is sleeping on the sofa.',
  'A cat naps on the couch.',
  'The car needs new tires.',
  'Stock markets fell sharply today.',
];
const search = 'a small pet resting';

const [first, ...rest] = await embed(env.OLLAMA_URL, {
  model: MODELS.embed,
  input: [...sentences, search],
  dimensions: EMBEDDING_DIMENSIONS,
});
const vectors = [first, ...rest];
const searchVector = vectors.pop() as number[];

console.log(`The model is ${MODELS.embed}. It turns any text into ${first.length} numbers.\n`);
console.log(`"${sentences[0]}" starts like this:`);
console.log(
  `  [${first
    .slice(0, 6)
    .map((n) => n.toFixed(3))
    .join(', ')}, ...]\n`,
);

console.log('How close are the sentences to each other? (1 = same meaning, 0 = unrelated)');
for (let i = 0; i < sentences.length; i++) {
  for (let j = i + 1; j < sentences.length; j++) {
    const score = cosineSimilarity(vectors[i], vectors[j]).toFixed(2);
    console.log(`  ${score}  "${sentences[i]}"  vs  "${sentences[j]}"`);
  }
}

console.log(`\nSearching for "${search}". Closest first:`);
sentences
  .map((sentence, i) => ({ sentence, score: cosineSimilarity(searchVector, vectors[i]) }))
  .sort((a, b) => b.score - a.score)
  .forEach(({ sentence, score }) => console.log(`  ${score.toFixed(2)}  "${sentence}"`));
