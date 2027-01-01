import { describe, expect, it } from 'vitest';
import { describeOllama, describeStorage } from '../src/index';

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

describe('describeStorage', () => {
  it('warns that documents are lost on restart when they are only in memory', () => {
    const text = describeStorage({ kind: 'memory' });
    expect(text).toMatch(/memory/i);
    expect(text).toMatch(/lost/i);
  });

  it('says documents are saved, and names the database, when MongoDB is ready', () => {
    const text = describeStorage({ kind: 'mongodb', database: 'citebook', indexReady: true });
    expect(text).toContain('saved in MongoDB (citebook)');
    expect(text).toMatch(/search is ready/i);
  });

  it('says search is not ready while the index is being built', () => {
    const text = describeStorage({ kind: 'mongodb', database: 'citebook', indexReady: false });
    expect(text).toContain('saved in MongoDB');
    expect(text).toMatch(/not ready/i);
  });
});
