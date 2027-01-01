import { vi } from 'vitest';
import type { ToolCall, ToolChatFn, ToolChatResult } from '../../src/llm/ollama';

/** A step where the model just answers. */
export function answers(text: string): ToolChatResult {
  return { text, toolCalls: [], tokens: 10, seconds: 0.5, model: 'pretend-model' };
}

/** A step where the model asks for tools. */
export function asks(...calls: ToolCall[]): ToolChatResult {
  return { text: '', toolCalls: calls, tokens: 4, seconds: 0.25, model: 'pretend-model' };
}

/**
 * A pretend model that gives these steps one after another. It records what it was sent, so a
 * test can check what the model saw in each round.
 */
export function scripted(...steps: ToolChatResult[]) {
  let next = 0;
  const fn = vi.fn<ToolChatFn>(async () => {
    const step = steps[Math.min(next, steps.length - 1)];
    next++;
    return step;
  });
  return fn;
}
