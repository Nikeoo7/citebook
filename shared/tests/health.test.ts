import { describe, expect, it } from 'vitest';
import { describeOllama } from '../src/index';

describe('describeOllama', () => {
  it('tells you how to start Ollama when it is not running', () => {
    const text = describeOllama({ running: false, installed: [], missing: ['qwen2.5:0.5b'] });
    expect(text).toMatch(/not running/i);
    expect(text).toContain('ollama serve');
  });

  it('tells you the exact commands for missing models', () => {
    const text = describeOllama({
      running: true,
      installed: [],
      missing: ['qwen2.5:0.5b', 'all-minilm'],
    });
    expect(text).toContain('ollama pull qwen2.5:0.5b and ollama pull all-minilm');
  });

  it('says the models are ready when nothing is missing', () => {
    const text = describeOllama({
      running: true,
      installed: ['qwen2.5:0.5b', 'all-minilm:latest'],
      missing: [],
    });
    expect(text).toMatch(/ready/i);
  });
});
