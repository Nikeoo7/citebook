'use client';

import { MAX_QUERY_LENGTH, type SearchHit } from '@citebook/shared';
import { useState, type FormEvent } from 'react';
import { ApiError, searchDocuments } from '@/lib/documents-api';

type State =
  | { kind: 'idle' }
  | { kind: 'searching' }
  | { kind: 'done'; query: string; hits: SearchHit[] }
  | { kind: 'failed'; message: string };

/**
 * Search your documents by meaning. The words you type are turned into numbers, and the chunks
 * whose numbers are closest come first, even when they use different words.
 */
export function SearchPanel() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });

  const searching = state.kind === 'searching';
  const canSearch = query.trim() !== '' && !searching;

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!canSearch) return;
    setState({ kind: 'searching' });
    try {
      const result = await searchDocuments({ query });
      setState({ kind: 'done', query: result.query, hits: result.hits });
    } catch (error) {
      setState({
        kind: 'failed',
        message: error instanceof ApiError ? error.message : 'Something went wrong.',
      });
    }
  }

  return (
    <section
      aria-labelledby="search-heading"
      className="flex w-full max-w-xl flex-col gap-3 text-left"
    >
      <h2 id="search-heading" className="text-xl font-semibold">
        Search by meaning
      </h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Finds the passages closest in meaning to your words, even when they use different words.
      </p>

      <form onSubmit={search} className="flex flex-col gap-3">
        <label htmlFor="search-query" className="text-sm font-medium">
          Search your documents
        </label>
        <input
          id="search-query"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={MAX_QUERY_LENGTH}
          placeholder="For example: how do two people edit at the same time?"
          className="rounded-md border border-zinc-300 bg-white p-2 text-base dark:border-zinc-700 dark:bg-zinc-900"
        />
        <button
          type="submit"
          disabled={!canSearch}
          className="self-start rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {searching ? 'Searching...' : 'Search'}
        </button>
      </form>

      <div aria-live="polite">
        {state.kind === 'failed' && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {state.message}
          </p>
        )}
        {state.kind === 'done' && state.hits.length === 0 && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Nothing to search yet. Add a document first.
          </p>
        )}
        {state.kind === 'done' && state.hits.length > 0 && (
          <>
            <p className="mb-2 text-xs text-zinc-600 dark:text-zinc-400">
              Closest first. The closeness goes from 1 (the same meaning) down to 0 (unrelated).
              Something is always closest, even when nothing is really related.
            </p>
            <ol className="flex flex-col gap-2">
              {state.hits.map((hit) => (
                <li
                  key={`${hit.documentId}-${hit.chunk.index}`}
                  className="rounded-md border border-zinc-200 p-2 dark:border-zinc-800"
                >
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {hit.documentTitle} · chunk {hit.chunk.index + 1} · closeness{' '}
                    {hit.score.toFixed(2)}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm">{hit.chunk.text}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}
