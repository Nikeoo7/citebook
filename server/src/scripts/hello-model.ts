/**
 * Step 1's "hello": ask the small model one question and print what it says.
 *
 *   npm run hello
 *   npm run hello -- "Explain a sticky note to a five-year-old"
 */
import { MODELS, describeOllama } from '@citebook/shared';
import { env } from '../config/env.js';
import { checkOllama, chatOnce } from '../llm/ollama.js';

const prompt = process.argv.slice(2).join(' ') || 'Say hello in one short sentence.';

const status = await checkOllama(env.OLLAMA_URL);
if (!status.running || status.missing.includes(MODELS.chat)) {
  console.error(describeOllama(status));
  process.exit(1);
}

console.log(`Asking ${MODELS.chat}: "${prompt}"`);
console.log('(The first answer is slow: the model is being loaded into memory.)\n');

const answer = await chatOnce(env.OLLAMA_URL, {
  model: MODELS.chat,
  messages: [{ role: 'user', content: prompt }],
});

console.log(answer.text);
console.log(
  `\n${answer.tokens} tokens in ${answer.seconds.toFixed(1)} s` +
    (answer.seconds > 0
      ? ` (${(answer.tokens / answer.seconds).toFixed(0)} tokens per second)`
      : ''),
);
