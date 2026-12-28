import type { SearchHit } from '@citebook/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchPanel } from './search-panel';

const fetchMock = vi.fn();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function hit(documentTitle: string, index: number, text: string, score: number): SearchHit {
  return {
    score,
    documentId: documentTitle.toLowerCase(),
    documentTitle,
    chunk: { index, text, start: 0, end: text.length },
  };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const box = () => screen.getByLabelText('Search your documents');
const button = () => screen.getByRole('button', { name: /^Search/ });

describe('SearchPanel', () => {
  it('cannot search for nothing', async () => {
    const user = userEvent.setup();
    render(<SearchPanel />);

    expect(button()).toBeDisabled();
    await user.type(box(), '   ');
    expect(button()).toBeDisabled();
    await user.type(box(), 'cats');
    expect(button()).toBeEnabled();
  });

  it('sends the search text, and shows the results in the order they came, with their closeness', async () => {
    fetchMock.mockResolvedValue(
      json(200, {
        query: 'where do cats sleep',
        hits: [
          hit('Pets', 0, 'Cats sleep on the sofa all day.', 0.8123),
          hit('News', 2, 'The stock market fell sharply today.', 0.0456),
        ],
      }),
    );
    const user = userEvent.setup();
    render(<SearchPanel />);

    await user.type(box(), 'where do cats sleep');
    await user.click(button());

    expect(await screen.findByText('Cats sleep on the sofa all day.')).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/search$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ query: 'where do cats sleep' });

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Pets · chunk 1 · closeness 0.81');
    expect(items[1]).toHaveTextContent('News · chunk 3 · closeness 0.05');
  });

  it('says it is searching, and does not allow a second search meanwhile', async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    render(<SearchPanel />);

    await user.type(box(), 'cats');
    await user.click(button());

    expect(screen.getByRole('button', { name: 'Searching...' })).toBeDisabled();
  });

  it('warns that something is always closest, even when it is not related', async () => {
    fetchMock.mockResolvedValue(json(200, { query: 'x', hits: [hit('Pets', 0, 'Cats.', 0.1)] }));
    const user = userEvent.setup();
    render(<SearchPanel />);

    await user.type(box(), 'x');
    await user.click(button());

    expect(await screen.findByText(/always closest/i)).toBeInTheDocument();
  });

  it('says to add a document first when there is nothing to search', async () => {
    fetchMock.mockResolvedValue(json(200, { query: 'cats', hits: [] }));
    const user = userEvent.setup();
    render(<SearchPanel />);

    await user.type(box(), 'cats');
    await user.click(button());

    expect(await screen.findByText(/add a document first/i)).toBeInTheDocument();
  });

  it('shows what the server said when it cannot search, and lets you try again', async () => {
    fetchMock.mockResolvedValueOnce(
      json(503, {
        error: { message: 'The model all-minilm is not downloaded. Run: ollama pull all-minilm' },
      }),
    );
    fetchMock.mockResolvedValueOnce(
      json(200, { query: 'cats', hits: [hit('Pets', 0, 'Cats.', 0.5)] }),
    );
    const user = userEvent.setup();
    render(<SearchPanel />);

    await user.type(box(), 'cats');
    await user.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent('ollama pull all-minilm');

    await user.click(button());

    expect(await screen.findByText('Cats.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    render(<SearchPanel />);

    await user.type(box(), 'cats');
    await user.click(button());

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
  });
});
