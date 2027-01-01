import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StorageStatus } from '@citebook/shared';
import { ServerStatus } from './server-status';

const fetchMock = vi.fn();

function healthAnswer(
  ollama: { running: boolean; installed: string[]; missing: string[] },
  storage: StorageStatus = { kind: 'memory' },
) {
  return { ok: true, json: async () => ({ status: 'ok', uptimeSeconds: 1, ollama, storage }) };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ServerStatus', () => {
  it('starts by saying it is checking', () => {
    fetchMock.mockReturnValue(new Promise(() => {})); // never answers
    render(<ServerStatus />);

    expect(screen.getByRole('status')).toHaveTextContent('Checking the server');
  });

  it('asks the health route and shows that the server and the models are ready', async () => {
    fetchMock.mockResolvedValue(
      healthAnswer({
        running: true,
        installed: ['qwen2.5:0.5b', 'all-minilm:latest'],
        missing: [],
      }),
    );
    render(<ServerStatus />);

    expect(await screen.findByText('Server online')).toBeInTheDocument();
    expect(await screen.findByText(/Models ready/)).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/health');
  });

  it('shows the exact command when a model is missing', async () => {
    fetchMock.mockResolvedValue(
      healthAnswer({ running: true, installed: ['all-minilm:latest'], missing: ['qwen2.5:0.5b'] }),
    );
    render(<ServerStatus />);

    expect(await screen.findByText(/ollama pull qwen2\.5:0\.5b/)).toBeInTheDocument();
  });

  it('says Ollama is not running, while the server itself is online', async () => {
    fetchMock.mockResolvedValue(
      healthAnswer({ running: false, installed: [], missing: ['qwen2.5:0.5b', 'all-minilm'] }),
    );
    render(<ServerStatus />);

    expect(await screen.findByText('Server online')).toBeInTheDocument();
    expect(await screen.findByText(/Ollama is not running/)).toBeInTheDocument();
  });

  it('warns that documents are lost on restart when they are only kept in memory', async () => {
    fetchMock.mockResolvedValue(
      healthAnswer({ running: true, installed: [], missing: [] }, { kind: 'memory' }),
    );
    render(<ServerStatus />);

    expect(await screen.findByText(/lost when the server restarts/)).toBeInTheDocument();
  });

  it('says documents are saved in MongoDB when the index is ready', async () => {
    fetchMock.mockResolvedValue(
      healthAnswer(
        { running: true, installed: [], missing: [] },
        { kind: 'mongodb', database: 'citebook', indexReady: true },
      ),
    );
    render(<ServerStatus />);

    expect(
      await screen.findByText(/saved in MongoDB \(citebook\), and search is ready/),
    ).toBeInTheDocument();
  });

  it('says search is not ready while the index is still being built', async () => {
    fetchMock.mockResolvedValue(
      healthAnswer(
        { running: true, installed: [], missing: [] },
        { kind: 'mongodb', database: 'citebook', indexReady: false },
      ),
    );
    render(<ServerStatus />);

    expect(await screen.findByText(/search index is not ready yet/)).toBeInTheDocument();
  });

  it('shows "offline" when the server answers with an error', async () => {
    fetchMock.mockResolvedValue({ ok: false });
    render(<ServerStatus />);

    expect(await screen.findByText(/Server offline/)).toBeInTheDocument();
  });

  it('shows "offline" when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<ServerStatus />);

    expect(await screen.findByText(/Server offline/)).toBeInTheDocument();
  });
});
