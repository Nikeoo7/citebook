import { MAX_MESSAGE_LENGTH } from '@citebook/shared';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { OllamaError } from '../src/llm/ollama';
import { SYSTEM_PROMPT } from '../src/llm/prompts';

const goodAnswer = {
  text: 'A sticky note is a small paper note.',
  tokens: 9,
  seconds: 1.5,
  model: 'qwen2.5:0.5b',
};

function setup(chat = vi.fn(async () => goodAnswer)) {
  return { chat, app: createApp({ chat }) };
}

// The route logs Ollama problems on purpose. Keep the test output quiet.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/chat', () => {
  it('answers a question with the text, the token count and the time', async () => {
    const { app } = setup();

    const res = await request(app).post('/api/chat').send({ message: 'What is a sticky note?' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      answer: goodAnswer.text,
      tokens: 9,
      seconds: 1.5,
      model: 'qwen2.5:0.5b',
    });
  });

  it('sends the standing instructions first, then the question (trimmed)', async () => {
    const { app, chat } = setup();

    await request(app).post('/api/chat').send({ message: '   What is a sticky note?  ' });

    expect(chat).toHaveBeenCalledWith([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: 'What is a sticky note?' },
    ]);
  });

  it.each([
    ['an empty question', { message: '' }, /Type a question/],
    ['a question of only spaces', { message: '    ' }, /Type a question/],
    ['a question that is too long', { message: 'x'.repeat(MAX_MESSAGE_LENGTH + 1) }, /under 2000/],
    ['a message that is not text', { message: 42 }, /./],
  ])('refuses %s with 400, and never calls the model', async (_name, body, pattern) => {
    const { app, chat } = setup();

    const res = await request(app).post('/api/chat').send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(pattern);
    expect(chat).not.toHaveBeenCalled();
  });

  it('explains the format when the body is missing', async () => {
    const { app, chat } = setup();

    const res = await request(app).post('/api/chat');

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('"message"');
    expect(chat).not.toHaveBeenCalled();
  });

  it('accepts a question exactly at the limit', async () => {
    const { app } = setup();

    const res = await request(app)
      .post('/api/chat')
      .send({ message: 'x'.repeat(MAX_MESSAGE_LENGTH) });

    expect(res.status).toBe(200);
  });

  it('answers 503 with the fix when Ollama is not running', async () => {
    const { app } = setup(
      vi.fn(async () => {
        throw new OllamaError('not-running', 'Could not reach Ollama');
      }),
    );

    const res = await request(app).post('/api/chat').send({ message: 'Hi' });

    expect(res.status).toBe(503);
    expect(res.body.error.message).toContain('ollama serve');
  });

  it('answers 503 with the pull command when the model is missing', async () => {
    const { app } = setup(
      vi.fn(async () => {
        throw new OllamaError('model-missing', 'no model');
      }),
    );

    const res = await request(app).post('/api/chat').send({ message: 'Hi' });

    expect(res.status).toBe(503);
    expect(res.body.error.message).toContain('ollama pull qwen2.5:0.5b');
  });

  it('answers 502 without technical details when the model fails', async () => {
    const { app } = setup(
      vi.fn(async () => {
        throw new OllamaError('failed', 'Ollama answered 500: secret internal detail');
      }),
    );

    const res = await request(app).post('/api/chat').send({ message: 'Hi' });

    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });

  it('answers 500 (and not a made-up reason) for an unexpected error', async () => {
    const { app } = setup(
      vi.fn(async () => {
        throw new Error('a real bug');
      }),
    );

    const res = await request(app).post('/api/chat').send({ message: 'Hi' });

    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('a real bug');
  });

  it('lets the web app origin call it from a browser (CORS preflight)', async () => {
    const { app } = setup();

    const res = await request(app)
      .options('/api/chat')
      .set('Origin', 'http://localhost:3200')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3200');
  });
});
