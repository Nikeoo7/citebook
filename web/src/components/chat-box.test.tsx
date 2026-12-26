import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatBox } from './chat-box';

const fetchMock = vi.fn();

const goodReply = {
  answer: 'A sticky note is a small paper note.',
  tokens: 9,
  seconds: 1.5,
  model: 'qwen2.5:0.5b',
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ChatBox', () => {
  it('cannot ask an empty question', () => {
    render(<ChatBox />);

    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
  });

  it('sends the question to the server and shows the answer with its numbers', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => goodReply });
    const user = userEvent.setup();
    render(<ChatBox />);

    await user.type(screen.getByLabelText(/ask the model anything/i), 'What is a sticky note?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText(goodReply.answer)).toBeInTheDocument();
    expect(screen.getByText(/qwen2\.5:0\.5b wrote 9 tokens in 1\.5\s+s/)).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/chat');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ message: 'What is a sticky note?' });
  });

  it('shows that it is waiting, and does not allow a second question meanwhile', async () => {
    fetchMock.mockReturnValue(new Promise(() => {})); // never answers
    const user = userEvent.setup();
    render(<ChatBox />);

    await user.type(screen.getByLabelText(/ask the model anything/i), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(screen.getByRole('button', { name: 'Thinking...' })).toBeDisabled();
    expect(screen.getByText(/first answer is slow/i)).toBeInTheDocument();
  });

  it('shows the explanation from the server when it refuses', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({
        error: { message: 'Ollama is not running. Open the Ollama app, or run: ollama serve' },
      }),
    });
    const user = userEvent.setup();
    render(<ChatBox />);

    await user.type(screen.getByLabelText(/ask the model anything/i), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ollama serve');
  });

  it('says so when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    render(<ChatBox />);

    await user.type(screen.getByLabelText(/ask the model anything/i), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
  });

  it('lets you ask again after an error', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => goodReply });
    const user = userEvent.setup();
    render(<ChatBox />);

    await user.type(screen.getByLabelText(/ask the model anything/i), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText(goodReply.answer)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
