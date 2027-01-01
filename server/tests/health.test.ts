import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createMemoryStore } from '../src/documents/store';

const ready = { running: true, installed: ['qwen2.5:0.5b', 'all-minilm:latest'], missing: [] };
const app = createApp({ getOllamaStatus: async () => ready });

describe('GET /api/health', () => {
  it('says the server is up and includes what Ollama reported', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(res.body.ollama).toEqual(ready);
  });

  it('says where documents are kept (memory unless a store is given)', async () => {
    const res = await request(app).get('/api/health');
    expect(res.body.storage).toEqual({ kind: 'memory' });
  });

  it('reports the storage status of the store it was given', async () => {
    const store = createMemoryStore();
    store.status = async () => ({ kind: 'mongodb', database: 'citebook', indexReady: false });
    const res = await request(
      createApp({ getOllamaStatus: async () => ready, documents: store }),
    ).get('/api/health');

    expect(res.body.storage).toEqual({ kind: 'mongodb', database: 'citebook', indexReady: false });
  });

  it('still answers when Ollama is not running, and says so', async () => {
    const notRunning = { running: false, installed: [], missing: ['qwen2.5:0.5b', 'all-minilm'] };
    const res = await request(createApp({ getOllamaStatus: async () => notRunning })).get(
      '/api/health',
    );

    expect(res.status).toBe(200);
    expect(res.body.ollama.running).toBe(false);
  });

  it('lets the web app origin call it from a browser (CORS)', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost:3200');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3200');
  });

  it('never grants permission to other origins', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    // With one allowed origin, cors always answers with that origin. A browser on another site
    // sees a mismatch and blocks the response, so the other origin must never be granted.
    const allowed = res.headers['access-control-allow-origin'];
    expect(allowed).toBe('http://localhost:3200');
    expect(allowed).not.toBe('https://evil.example');
    expect(allowed).not.toBe('*');
  });
});

describe('unknown routes', () => {
  it('answer 404 with a JSON error', async () => {
    const res = await request(app).get('/api/nope');

    expect(res.status).toBe(404);
    expect(res.body.error.message).toContain('/api/nope');
  });
});
