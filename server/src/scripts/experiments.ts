/**
 * Two small experiments that show how a model really behaves.
 *
 *   npm run experiments
 *
 * 1. Temperature: the same question asked three times. At 0 the answers repeat; high they wander.
 * 2. No memory: a model forgets everything between requests, unless we send the history again.
 */
import { MODELS, describeOllama, type ChatMessage } from '@citebook/shared';
import { env } from '../config/env.js';
import { checkOllama, chatOnce } from '../llm/ollama.js';

const status = await checkOllama(env.OLLAMA_URL);
if (!status.running || status.missing.includes(MODELS.chat)) {
  console.error(describeOllama(status));
  process.exit(1);
}

async function ask(messages: ChatMessage[], temperature: number) {
  const result = await chatOnce(env.OLLAMA_URL, {
    model: MODELS.chat,
    messages,
    temperature,
    maxTokens: 60,
  });
  return result.text.replace(/\s+/g, ' ');
}

console.log('EXPERIMENT 1: temperature (the model rolling dice)');
const question = 'Give me a name for a pet goldfish. Reply with just the name.';
for (const temperature of [0, 1.5]) {
  console.log(`\n  temperature ${temperature}:`);
  for (let i = 1; i <= 3; i++) {
    console.log(`    try ${i}: ${await ask([{ role: 'user', content: question }], temperature)}`);
  }
}

console.log('\nEXPERIMENT 2: the model has no memory');
const intro: ChatMessage = { role: 'user', content: 'My name is Nikesh. Please remember it.' };
const followUp: ChatMessage = { role: 'user', content: 'What is my name?' };

const reply = await ask([intro], 0);
console.log(`\n  You:    ${intro.content}\n  Model:  ${reply}`);

console.log('\n  A NEW request that only contains the second question:');
console.log(`  You:    ${followUp.content}\n  Model:  ${await ask([followUp], 0)}`);

console.log('\n  A request that sends the whole conversation again:');
const history: ChatMessage[] = [intro, { role: 'assistant', content: reply }, followUp];
console.log(`  You:    ${followUp.content}\n  Model:  ${await ask(history, 0)}`);

console.log(
  '\nThe app has to carry the conversation. The model itself forgets after every answer.\n' +
    '(A very small model can still get it wrong, even with the history. That is normal.)',
);
