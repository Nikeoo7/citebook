'use client';

import {
  MAX_DOCUMENT_CHARS,
  MAX_TITLE_LENGTH,
  type Chunk,
  type DocumentSummary,
} from '@citebook/shared';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ApiError,
  addDocument,
  deleteDocument,
  getDocument,
  listDocuments,
} from '@/lib/documents-api';
import { ChunkList } from './chunk-list';

/** Reads a file the person picked, as text. */
function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong.';
}

type Opened =
  | { id: string; status: 'loading' }
  | { id: string; status: 'ready'; chunks: Chunk[] }
  | { id: string; status: 'failed'; message: string };

/**
 * Add documents, see them listed, and look at the chunks each one was split into.
 * (Documents live in the server's memory for now: they are gone when it restarts.)
 */
export function DocumentsPanel() {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDocuments((await listDocuments()).documents);
      setListError(null);
    } catch (error) {
      setListError(messageOf(error));
    }
  }, []);

  useEffect(() => {
    // Load the list once, when the panel first appears.
    void refresh();
  }, [refresh]);

  const tooLong = text.length > MAX_DOCUMENT_CHARS;
  const canAdd = title.trim() !== '' && text.trim() !== '' && !tooLong && !adding;

  async function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setText(await readFileAsText(file));
      // Use the file name as the title, unless the person already typed one.
      setTitle(
        (current) => current || file.name.replace(/\.[^.]+$/, '').slice(0, MAX_TITLE_LENGTH),
      );
      setFormError(null);
    } catch {
      setFormError('That file could not be read.');
    }
    event.target.value = ''; // so picking the same file again still counts
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!canAdd) return;
    setAdding(true);
    setFormError(null);
    try {
      await addDocument({ title, text });
      setTitle('');
      setText('');
      await refresh();
    } catch (error) {
      setFormError(messageOf(error));
    } finally {
      setAdding(false);
    }
  }

  async function toggleChunks(id: string) {
    if (opened?.id === id) {
      setOpened(null); // it was open: close it
      return;
    }
    setOpened({ id, status: 'loading' });
    try {
      const detail = await getDocument(id);
      // Ignore the answer if the person has opened something else in the meantime.
      setOpened((now) => (now?.id === id ? { id, status: 'ready', chunks: detail.chunks } : now));
    } catch (error) {
      setOpened((now) =>
        now?.id === id ? { id, status: 'failed', message: messageOf(error) } : now,
      );
    }
  }

  async function remove(id: string) {
    try {
      await deleteDocument(id);
      setOpened((now) => (now?.id === id ? null : now));
      await refresh();
    } catch (error) {
      setListError(messageOf(error));
    }
  }

  return (
    <section
      aria-labelledby="documents-heading"
      className="flex w-full max-w-xl flex-col gap-4 text-left"
    >
      <h2 id="documents-heading" className="text-xl font-semibold">
        Your documents
      </h2>

      <form onSubmit={add} className="flex flex-col gap-3">
        <label htmlFor="doc-title" className="text-sm font-medium">
          Title
        </label>
        <input
          id="doc-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={MAX_TITLE_LENGTH}
          className="rounded-md border border-zinc-300 bg-white p-2 text-base dark:border-zinc-700 dark:bg-zinc-900"
        />

        <label htmlFor="doc-text" className="text-sm font-medium">
          Text
        </label>
        <textarea
          id="doc-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={6}
          placeholder="Paste some text here, or choose a .txt or .md file below"
          className="rounded-md border border-zinc-300 bg-white p-3 text-base dark:border-zinc-700 dark:bg-zinc-900"
        />
        <p
          className={`text-xs ${tooLong ? 'text-red-600 dark:text-red-400' : 'text-zinc-600 dark:text-zinc-400'}`}
        >
          {text.length.toLocaleString('en-US')} of {MAX_DOCUMENT_CHARS.toLocaleString('en-US')}{' '}
          characters
          {tooLong && ': too long. Shorten it, or split it into two documents.'}
        </p>

        <label htmlFor="doc-file" className="text-sm font-medium">
          Or choose a .txt or .md file
        </label>
        <input
          id="doc-file"
          type="file"
          accept=".txt,.md,.markdown,text/plain,text/markdown"
          onChange={pickFile}
          className="text-sm"
        />

        <button
          type="submit"
          disabled={!canAdd}
          className="self-start rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {adding ? 'Adding...' : 'Add document'}
        </button>
        {adding && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Cutting the text into chunks and turning each one into numbers. The first document is
            slow, because the embedding model is being loaded into memory.
          </p>
        )}
        {formError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {formError}
          </p>
        )}
      </form>

      <div>
        {listError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {listError}
          </p>
        )}
        {documents === null && !listError && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading your documents...</p>
        )}
        {documents?.length === 0 && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No documents yet. Add one above. There are two to try in the samples folder.
          </p>
        )}
        <ul className="flex flex-col gap-3">
          {documents?.map((doc) => (
            <li key={doc.id} className="rounded-md border border-zinc-300 p-3 dark:border-zinc-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{doc.title}</p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {doc.chunkCount} {doc.chunkCount === 1 ? 'chunk' : 'chunks'} ·{' '}
                    {doc.chars.toLocaleString('en-US')} characters
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    aria-expanded={opened?.id === doc.id}
                    aria-label={`${opened?.id === doc.id ? 'Hide' : 'Show'} chunks of ${doc.title}`}
                    onClick={() => toggleChunks(doc.id)}
                    className="rounded-md border border-zinc-400 px-3 py-1 text-sm"
                  >
                    {opened?.id === doc.id ? 'Hide chunks' : 'Show chunks'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${doc.title}`}
                    onClick={() => remove(doc.id)}
                    className="rounded-md border border-zinc-400 px-3 py-1 text-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>

              {opened?.id === doc.id && (
                <div className="mt-3">
                  {opened.status === 'loading' && (
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading chunks...</p>
                  )}
                  {opened.status === 'failed' && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {opened.message}
                    </p>
                  )}
                  {opened.status === 'ready' && (
                    <>
                      <p className="mb-2 text-xs text-zinc-600 dark:text-zinc-400">
                        The highlighted words repeat the end of the chunk before (the overlap).
                      </p>
                      <ChunkList chunks={opened.chunks} />
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
