import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_LENGTH, type ChatMessage } from '../src/index';

describe('chat types', () => {
  it('limits a question to a size a small model can read', () => {
    expect(MAX_MESSAGE_LENGTH).toBe(2000);
  });

  it('describes a conversation as a list of role + content messages', () => {
    const conversation: ChatMessage[] = [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
    ];
    expect(conversation.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
  });
});
