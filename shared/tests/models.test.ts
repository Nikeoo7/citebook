import { describe, expect, it } from 'vitest';
import { MODELS, findMissingModels } from '../src/index';

describe('MODELS', () => {
  it('names a small answer model and a small search model', () => {
    expect(MODELS.chat).toBe('qwen2.5:0.5b');
    expect(MODELS.embed).toBe('all-minilm');
  });
});

describe('findMissingModels', () => {
  it('reports nothing when everything is installed', () => {
    expect(findMissingModels(['qwen2.5:0.5b', 'all-minilm:latest'], Object.values(MODELS))).toEqual(
      [],
    );
  });

  it('treats "name" and "name:latest" as the same model', () => {
    expect(findMissingModels(['all-minilm:latest'], ['all-minilm'])).toEqual([]);
    expect(findMissingModels(['all-minilm'], ['all-minilm'])).toEqual([]);
  });

  it('lists what is missing, in the order asked', () => {
    expect(findMissingModels(['all-minilm:latest'], ['qwen2.5:0.5b', 'all-minilm'])).toEqual([
      'qwen2.5:0.5b',
    ]);
    expect(findMissingModels([], ['qwen2.5:0.5b', 'all-minilm'])).toEqual([
      'qwen2.5:0.5b',
      'all-minilm',
    ]);
  });

  it('does not mistake another size of the same model for the wanted one', () => {
    expect(findMissingModels(['qwen2.5:1.5b'], ['qwen2.5:0.5b'])).toEqual(['qwen2.5:0.5b']);
  });
});
