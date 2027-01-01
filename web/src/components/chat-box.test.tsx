import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatBox } from './chat-box';

const fetchMock = vi.fn();

const token = (text: string) => JSON.stringify({ type: 'token', text }) + '\n';
const done =
  JSON.stringify({ type: 'done', tokens: 9, seconds: 1.5, model: 'qwen2.5:0.5b' }) + '\n';

/** A pretend answer that the test hands out piece by piece, like the model would. */
function liveAnswer() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    body,
    send: (text: string) => act(async () => controller.enqueue(encoder.encode(text))),
    finish: () => act(async () => controller.close()),
    breakIt: () => act(async () => controller.error(new TypeError('network error'))),
    /** Break the answer with the given error (used when the request is cancelled). */
    fail: (error: unknown) => controller.error(error),
  };
}

/** A fetch that gives back the live answer, and breaks it when the request is cancelled. */
function answerWith(live: ReturnType<typeof liveAnswer>) {
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
    init.signal?.addEventListener('abort', () => {
      live.body.cancel().catch(() => {});
    });
    return new Response(live.body, { status: 200 });
  });
}

/**
 * Like the real fetch: the answer is handed back at once, and when the request is cancelled
 * later, the body that is still being read breaks with an AbortError.
 */
function answerThatBreaksOnStop(live: ReturnType<typeof liveAnswer>) {
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
    init.signal?.addEventListener('abort', () =>
      live.fail(new DOMException('aborted', 'AbortError')),
    );
    return new Response(live.body, { status: 200 });
  });
}

async function askQuestion(text = 'What is a sticky note?') {
  const user = userEvent.setup();
  render(<ChatBox />);
  await user.type(screen.getByLabelText(/ask the model anything/i), text);
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  return user;
}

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

  it('sends the question to the streaming endpoint', async () => {
    const live = liveAnswer();
    answerWith(live);

    await askQuestion();

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/chat/stream');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ message: 'What is a sticky note?' });
  });

  it('shows a waiting message until the first word arrives, with a Stop button', async () => {
    const live = liveAnswer();
    answerWith(live);

    await askQuestion();

    expect(await screen.findByText(/first answer is slow/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
  });

  it('shows the answer growing word by word, then the numbers when it is done', async () => {
    const live = liveAnswer();
    answerWith(live);
    await askQuestion();

    await live.send(token('A sticky'));
    expect(await screen.findByText('A sticky')).toBeInTheDocument();
    expect(screen.queryByText(/first answer is slow/i)).not.toBeInTheDocument();

    await live.send(token(' note'));
    expect(await screen.findByText('A sticky note')).toBeInTheDocument();
    expect(screen.queryByText(/wrote/)).not.toBeInTheDocument(); // not finished yet

    await live.send(done);
    expect(
      await screen.findByText(/qwen2\.5:0\.5b wrote 9 tokens in 1\.5\s+s/),
    ).toBeInTheDocument();
    expect(screen.getByText('A sticky note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeEnabled();
  });

  it('keeps what had arrived and says "Stopped" when you press Stop', async () => {
    const live = liveAnswer();
    answerThatBreaksOnStop(live);
    const user = await askQuestion();
    await live.send(token('A sticky'));
    await screen.findByText('A sticky');

    await user.click(screen.getByRole('button', { name: 'Stop' }));

    expect(await screen.findByText('Stopped.')).toBeInTheDocument();
    expect(screen.getByText('A sticky')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeEnabled();
  });

  it('tells the request to cancel when you press Stop', async () => {
    const live = liveAnswer();
    answerThatBreaksOnStop(live);
    const user = await askQuestion();

    await user.click(await screen.findByRole('button', { name: 'Stop' }));

    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('cancels the request when the page is left in the middle of an answer', async () => {
    const live = liveAnswer();
    answerWith(live);
    const user = userEvent.setup();
    const { unmount } = render(<ChatBox />);
    await user.type(screen.getByLabelText(/ask the model anything/i), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    unmount();

    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('shows the explanation from the server when it refuses before the answer starts', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { message: 'Ollama is not running. Open the Ollama app, or run: ollama serve' },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await askQuestion('Hello');

    expect(await screen.findByRole('alert')).toHaveTextContent('ollama serve');
    expect(screen.getByRole('button', { name: 'Ask' })).toBeEnabled();
  });

  it('still shows a plain message when the refusal is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('Bad gateway', { status: 502 }));

    await askQuestion('Hello');

    expect(await screen.findByRole('alert')).toHaveTextContent(/something went wrong/i);
  });

  it('says so when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await askQuestion('Hello');

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
  });

  it('keeps the words that arrived and shows the problem when the model fails halfway', async () => {
    const live = liveAnswer();
    answerWith(live);
    await askQuestion();

    await live.send(token('A sticky'));
    await live.send(
      JSON.stringify({ type: 'error', message: 'The model could not answer.' }) + '\n',
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('The model could not answer.');
    expect(screen.getByText('A sticky')).toBeInTheDocument();
  });

  it('says the connection was lost when the network breaks halfway', async () => {
    const live = liveAnswer();
    answerWith(live);
    await askQuestion();

    await live.send(token('A sticky'));
    await live.breakIt();

    expect(await screen.findByRole('alert')).toHaveTextContent(/connection was lost/i);
    expect(screen.getByText('A sticky')).toBeInTheDocument();
  });

  it('says the answer was cut off when the stream ends without a done line', async () => {
    const live = liveAnswer();
    answerWith(live);
    await askQuestion();

    await live.send(token('A sticky'));
    await live.finish();

    expect(await screen.findByRole('alert')).toHaveTextContent(/cut off/i);
    expect(screen.getByText('A sticky')).toBeInTheDocument();
  });

  it('lets you ask again after an error, and starts the new answer empty', async () => {
    const live = liveAnswer();
    answerWith(live);
    const user = await askQuestion();
    await live.send(token('Old words'));
    await live.breakIt();
    await screen.findByRole('alert');

    const second = liveAnswer();
    answerWith(second);
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await second.send(token('New words'));

    expect(await screen.findByText('New words')).toBeInTheDocument();
    expect(screen.queryByText('Old words')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('when answering from documents', () => {
    const sourcesLine =
      JSON.stringify({
        type: 'sources',
        sources: [
          {
            number: 1,
            documentId: 'd1',
            documentTitle: 'Pets',
            chunkIndex: 0,
            text: 'Cats sleep on the sofa.',
            score: 0.61,
          },
        ],
      }) + '\n';

    async function askDocuments(text = 'Where do cats sleep?') {
      const user = userEvent.setup();
      render(<ChatBox endpoint="/api/ask/stream" label="Ask your documents" />);
      await user.type(screen.getByLabelText('Ask your documents'), text);
      await user.click(screen.getByRole('button', { name: 'Ask' }));
      return user;
    }

    it('sends the question to the documents endpoint', async () => {
      const live = liveAnswer();
      answerWith(live);

      await askDocuments();

      expect(String(fetchMock.mock.calls[0][0])).toContain('/api/ask/stream');
    });

    it('shows the sources that arrive before the first word, and marks the one that is cited', async () => {
      const live = liveAnswer();
      answerWith(live);
      await askDocuments();

      await live.send(sourcesLine);
      expect(await screen.findByText('Cats sleep on the sofa.')).toBeInTheDocument();
      expect(screen.queryByText('cited')).not.toBeInTheDocument();

      await live.send(token('On the sofa [1].'));
      expect(await screen.findByText('cited')).toBeInTheDocument();
    });

    it('keeps the sources when the answer is stopped', async () => {
      const live = liveAnswer();
      answerThatBreaksOnStop(live);
      const user = await askDocuments();
      await live.send(sourcesLine);
      await live.send(token('On the'));

      await user.click(screen.getByRole('button', { name: 'Stop' }));

      expect(await screen.findByText('Stopped.')).toBeInTheDocument();
      expect(screen.getByText('Cats sleep on the sofa.')).toBeInTheDocument();
    });

    it('clears the old sources when a new question is asked', async () => {
      const live = liveAnswer();
      answerWith(live);
      const user = await askDocuments();
      await live.send(sourcesLine);
      await live.send(token('On the sofa [1].'));
      await live.send(done);
      await screen.findByText(/wrote 9 tokens/);

      const second = liveAnswer();
      answerWith(second);
      await user.click(screen.getByRole('button', { name: 'Ask' }));

      expect(screen.queryByText('Cats sleep on the sofa.')).not.toBeInTheDocument();
    });

    it('does not show "wrote 0 tokens" for a fixed sentence that no model wrote', async () => {
      const live = liveAnswer();
      answerWith(live);
      await askDocuments();

      await live.send(JSON.stringify({ type: 'sources', sources: [] }) + '\n');
      await live.send(token('I could not find that in your documents.'));
      await live.send(
        JSON.stringify({ type: 'done', tokens: 0, seconds: 0, model: 'none' }) + '\n',
      );

      expect(
        await screen.findByText('I could not find that in your documents.'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/wrote 0 tokens/)).not.toBeInTheDocument();
    });
  });

  describe('when the model may use tools', () => {
    const toolLine =
      JSON.stringify({
        type: 'tool',
        name: 'search_documents',
        arguments: { query: 'cats' },
        result: 'Found 1 passage',
      }) + '\n';

    async function askWithTools() {
      const user = userEvent.setup();
      render(<ChatBox endpoint="/api/agent/stream" label="Ask with tools" />);
      await user.type(screen.getByLabelText('Ask with tools'), 'Where do cats sleep?');
      await user.click(screen.getByRole('button', { name: 'Ask' }));
      return user;
    }

    it('sends the question to the agent endpoint', async () => {
      const live = liveAnswer();
      answerWith(live);

      await askWithTools();

      expect(String(fetchMock.mock.calls[0][0])).toContain('/api/agent/stream');
    });

    it('shows each tool the model used, with what it asked for and what came back', async () => {
      const live = liveAnswer();
      answerWith(live);
      await askWithTools();

      await live.send(toolLine);

      const list = await screen.findByRole('region', { name: 'Tools used' });
      expect(list).toHaveTextContent('search_documents');
      expect(list).toHaveTextContent('query: "cats"');
      expect(list).toHaveTextContent('Found 1 passage');
    });

    it('keeps the tools on screen while the answer arrives, and clears them for a new question', async () => {
      const live = liveAnswer();
      answerWith(live);
      const user = await askWithTools();
      await live.send(toolLine);
      await live.send(token('On the sofa.'));
      await live.send(done);

      expect(await screen.findByText(/wrote 9 tokens/)).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Tools used' })).toBeInTheDocument();

      const second = liveAnswer();
      answerWith(second);
      await user.click(screen.getByRole('button', { name: 'Ask' }));

      expect(screen.queryByRole('region', { name: 'Tools used' })).not.toBeInTheDocument();
    });
  });
});
