import { MODELS } from '@citebook/shared';
import type { OllamaError } from './ollama.js';

/**
 * Says what is wrong in words a person can act on, and which HTTP status fits. The technical
 * detail goes to the log only, never to the screen.
 */
export function explainOllamaError(error: OllamaError): { status: number; message: string } {
  console.error(`Ollama problem (${error.kind}): ${error.message}`);
  if (error.kind === 'not-running') {
    return {
      status: 503,
      message: 'Ollama is not running. Open the Ollama app, or run: ollama serve',
    };
  }
  if (error.kind === 'model-missing') {
    const model = error.model ?? MODELS.chat;
    return {
      status: 503,
      message: `The model ${model} is not downloaded. Run: ollama pull ${model}`,
    };
  }
  return { status: 502, message: 'The model could not answer. Please try again.' };
}
