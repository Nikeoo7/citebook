import type { Chunk, DocumentSummary } from '@citebook/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentsPanel } from './documents-panel';

const fetchMock = vi.fn();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const chunksOf = (title: string): Chunk[] => [
  { index: 0, text: `${title}: Cats sleep a lot. Dogs chase balls.`, start: 0, end: 40 },
  { index: 1, text: 'balls. Birds sing at dawn.', start: 34, end: 60 },
];

function summary(id: string, title: string, chunkCount = 2): DocumentSummary {
  return { id, title, chars: 1234, chunkCount, createdAt: '2026-12-27T10:00:00.000Z' };
}

/** A tiny pretend server, so the panel can be tested the way it really behaves. */
function fakeServer(initial: DocumentSummary[] = []) {
  const docs = [...initial];
  const calls: { method: string; path: string; body?: unknown }[] = [];
  let nextId = 100;

  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = new URL(url).pathname;
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const id = path.split('/')[3];

    if (method === 'GET' && !id) return json(200, { documents: docs });
    if (method === 'POST') {
      const { title, text } = JSON.parse(String(init.body));
      const doc = summary(String(nextId++), title, 1);
      doc.chars = text.length;
      docs.push(doc);
      return json(201, { document: doc });
    }
    const doc = docs.find((d) => d.id === id);
    if (!doc) return json(404, { error: { message: 'Document not found' } });
    if (method === 'GET') return json(200, { document: doc, chunks: chunksOf(doc.title) });
    docs.splice(docs.indexOf(doc), 1); // DELETE
    return new Response(null, { status: 204 });
  });

  return { calls, docs };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const titleBox = () => screen.getByLabelText('Title');
const textBox = () => screen.getByLabelText('Text');
const addButton = () => screen.getByRole('button', { name: 'Add document' });

describe('DocumentsPanel: the list', () => {
  it('says it is loading, then that there are no documents yet', async () => {
    fakeServer();
    render(<DocumentsPanel />);

    expect(screen.getByText(/loading your documents/i)).toBeInTheDocument();
    expect(await screen.findByText(/no documents yet/i)).toBeInTheDocument();
  });

  it('lists each document with its number of chunks and characters', async () => {
    fakeServer([summary('1', 'Corkboard notes', 6), summary('2', 'Short one', 1)]);
    render(<DocumentsPanel />);

    expect(await screen.findByText('Corkboard notes')).toBeInTheDocument();
    expect(screen.getByText('6 chunks · 1,234 characters')).toBeInTheDocument();
    expect(screen.getByText('1 chunk · 1,234 characters')).toBeInTheDocument(); // singular
  });

  it('says so when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<DocumentsPanel />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
    expect(screen.queryByText(/loading your documents/i)).not.toBeInTheDocument();
  });
});

describe('DocumentsPanel: adding', () => {
  it('cannot add until there is a title and some text', async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText(/no documents yet/i);

    expect(addButton()).toBeDisabled();
    await user.type(titleBox(), 'Notes');
    expect(addButton()).toBeDisabled();
    await user.click(textBox());
    await user.paste('   ');
    expect(addButton()).toBeDisabled(); // spaces are not text
    await user.paste('Some words');
    expect(addButton()).toBeEnabled();
  });

  it('sends the title and text, shows the new document, and clears the form', async () => {
    const server = fakeServer();
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText(/no documents yet/i);

    await user.type(titleBox(), 'Notes');
    await user.click(textBox());
    await user.paste('Cats sleep a lot.');
    await user.click(addButton());

    expect(await screen.findByText('Notes')).toBeInTheDocument();
    expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({
      title: 'Notes',
      text: 'Cats sleep a lot.',
    });
    expect(titleBox()).toHaveValue('');
    expect(textBox()).toHaveValue('');
  });

  it('explains the wait while a document is being cut up and embedded', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit = {}) =>
      init.method === 'POST' ? new Promise(() => {}) : json(200, { documents: [] }),
    );
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText(/no documents yet/i);

    await user.type(titleBox(), 'Notes');
    await user.click(textBox());
    await user.paste('Some words');
    await user.click(addButton());

    expect(screen.getByRole('button', { name: 'Adding...' })).toBeDisabled();
    expect(screen.getByText(/embedding model is being loaded/i)).toBeInTheDocument();
  });

  it('shows what the server said when it refuses, and keeps what was typed', async () => {
    fakeServer();
    fetchMock.mockImplementationOnce(async () => json(200, { documents: [] })); // the first list
    fetchMock.mockImplementationOnce(async () =>
      json(409, { error: { message: 'You can keep up to 20 documents. Delete one first.' } }),
    );
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText(/no documents yet/i);

    await user.type(titleBox(), 'Notes');
    await user.click(textBox());
    await user.paste('Some words');
    await user.click(addButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Delete one first.');
    expect(titleBox()).toHaveValue('Notes');
    expect(textBox()).toHaveValue('Some words');
    expect(addButton()).toBeEnabled(); // can try again
  });

  it('fills in the text and a title from a chosen file', async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText(/no documents yet/i);

    const file = new File(['# Corkboard\n\nSticky notes.'], 'corkboard-notes.md', {
      type: 'text/markdown',
    });
    await user.upload(screen.getByLabelText(/choose a \.txt or \.md file/i), file);

    expect(await screen.findByDisplayValue(/Sticky notes\./)).toBeInTheDocument();
    expect(titleBox()).toHaveValue('corkboard-notes');
  });

  it('keeps a title that was already typed when a file is chosen', async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText(/no documents yet/i);

    await user.type(titleBox(), 'My own title');
    await user.upload(
      screen.getByLabelText(/choose a \.txt or \.md file/i),
      new File(['hello'], 'other.txt', { type: 'text/plain' }),
    );

    expect(await screen.findByDisplayValue('hello')).toBeInTheDocument();
    expect(titleBox()).toHaveValue('My own title');
  });

  it('counts characters, and blocks a text that is too long', async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText(/no documents yet/i);
    await user.type(titleBox(), 'Big');

    fireEvent.change(textBox(), { target: { value: 'x'.repeat(100_001) } });

    expect(screen.getByText(/100,001 of 100,000 characters/)).toBeInTheDocument();
    expect(screen.getByText(/too long/i)).toBeInTheDocument();
    expect(addButton()).toBeDisabled();

    fireEvent.change(textBox(), { target: { value: 'x'.repeat(100_000) } });
    expect(addButton()).toBeEnabled();
  });
});

describe('DocumentsPanel: looking at chunks', () => {
  it('shows the chunks of a document, with the overlap highlighted, and hides them again', async () => {
    fakeServer([summary('1', 'Corkboard notes')]);
    const user = userEvent.setup();
    render(<DocumentsPanel />);

    const toggle = await screen.findByRole('button', { name: 'Show chunks of Corkboard notes' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);

    expect(await screen.findByText('Chunk 2 · characters 34 to 60')).toBeInTheDocument();
    expect(screen.getByTitle(/also at the end of the previous chunk/i)).toHaveTextContent('balls.');
    const hide = screen.getByRole('button', { name: 'Hide chunks of Corkboard notes' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');

    await user.click(hide);

    expect(screen.queryByText(/Chunk 1/)).not.toBeInTheDocument();
  });

  it('shows the problem when the chunks cannot be loaded', async () => {
    const server = fakeServer([summary('1', 'Corkboard notes')]);
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText('Corkboard notes');
    server.docs.length = 0; // the document disappears on the server

    await user.click(screen.getByRole('button', { name: 'Show chunks of Corkboard notes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Document not found');
  });

  it('shows the chunks of one document at a time', async () => {
    fakeServer([summary('1', 'First'), summary('2', 'Second')]);
    const user = userEvent.setup();
    render(<DocumentsPanel />);

    await user.click(await screen.findByRole('button', { name: 'Show chunks of First' }));
    await screen.findByText(/First: Cats sleep/);
    await user.click(screen.getByRole('button', { name: 'Show chunks of Second' }));

    expect(await screen.findByText(/Second: Cats sleep/)).toBeInTheDocument();
    expect(screen.queryByText(/First: Cats sleep/)).not.toBeInTheDocument();
  });
});

describe('DocumentsPanel: deleting', () => {
  it('removes the document from the list and from the server', async () => {
    const server = fakeServer([summary('1', 'First'), summary('2', 'Second')]);
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText('First');

    await user.click(screen.getByRole('button', { name: 'Delete First' }));

    expect(await screen.findByText('Second')).toBeInTheDocument();
    expect(screen.queryByText('First')).not.toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'DELETE' && c.path === '/api/documents/1')).toBe(
      true,
    );
  });

  it('closes the chunks of a document that was deleted', async () => {
    fakeServer([summary('1', 'First')]);
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await user.click(await screen.findByRole('button', { name: 'Show chunks of First' }));
    await screen.findByText(/Chunk 1/);

    await user.click(screen.getByRole('button', { name: 'Delete First' }));

    expect(await screen.findByText(/no documents yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/Chunk 1/)).not.toBeInTheDocument();
  });

  it('shows the problem when a delete fails, and keeps the document', async () => {
    fakeServer([summary('1', 'First')]);
    const user = userEvent.setup();
    render(<DocumentsPanel />);
    await screen.findByText('First');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await user.click(screen.getByRole('button', { name: 'Delete First' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
    const list = screen.getByRole('list');
    expect(within(list).getByText('First')).toBeInTheDocument();
  });
});
