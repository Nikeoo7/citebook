/**
 * Measures how well the REAL models do on the eval questions.
 *
 *   npm run eval              search only (needs just the embedding model)
 *   npm run eval -- --models  also the answers and the tool choices (slower: asks the chat model)
 *
 * The same questions run in the automatic tests with pretend models. Here the real ones answer, so
 * the numbers show how good the small models really are. Results vary a little between runs.
 */
import { MODELS, describeOllama } from '@citebook/shared';
import { env } from '../config/env.js';
import { formatReport, runEval } from '../evals/run.js';
import { EMBEDDING_DIMENSIONS } from '@citebook/shared';
import { checkOllama, chatStream, chatWithTools, embed } from '../llm/ollama.js';
import { CHAT_SETTINGS } from '../llm/settings.js';

const withModels = process.argv.includes('--models');

const status = await checkOllama(env.OLLAMA_URL);
const needed: string[] = withModels ? [MODELS.embed, MODELS.chat] : [MODELS.embed];
if (!status.running || needed.some((name) => status.missing.includes(name))) {
  console.error(describeOllama(status));
  process.exit(1);
}

const agentModel = env.AGENT_MODEL ?? MODELS.chat;
console.log(
  withModels
    ? `Running the evals with ${MODELS.embed} (search), ${MODELS.chat} (answers) and ${agentModel} (tools)...\n`
    : `Running the search eval with ${MODELS.embed}...\n`,
);

const report = await runEval({
  embed: (texts) =>
    embed(env.OLLAMA_URL, { model: MODELS.embed, input: texts, dimensions: EMBEDDING_DIMENSIONS }),
  ...(withModels && {
    answer: (messages, signal) =>
      chatStream(env.OLLAMA_URL, { model: MODELS.chat, messages, signal, ...CHAT_SETTINGS }),
    agentChat: (messages, tools, signal) =>
      chatWithTools(env.OLLAMA_URL, {
        model: agentModel,
        messages,
        tools,
        signal,
        ...CHAT_SETTINGS,
      }),
  }),
});

console.log(formatReport(report));
