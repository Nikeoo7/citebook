'use client';

import { MAX_MESSAGE_LENGTH, type ChatRequest, type ChatResponse } from '@citebook/shared';
import { useState, type FormEvent } from 'react';
import { SERVER_URL } from '@/lib/config';

type State =
  | { kind: 'idle' }
  | { kind: 'waiting' }
  | { kind: 'answered'; reply: ChatResponse }
  | { kind: 'failed'; message: string };

/**
 * A plain question box: type, press Ask, wait, read the whole answer.
 * Step 3 replaces the waiting with words that appear as the model writes them.
 */
export function ChatBox() {
  const [question, setQuestion] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });

  const waiting = state.kind === 'waiting';
  const canAsk = question.trim().length > 0 && !waiting;

  async function ask(event: FormEvent) {
    event.preventDefault();
    if (!canAsk) return;
    setState({ kind: 'waiting' });
    try {
      const body: ChatRequest = { message: question };
      const res = await fetch(`${SERVER_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setState({ kind: 'failed', message: data?.error?.message ?? 'Something went wrong.' });
        return;
      }
      setState({ kind: 'answered', reply: data as ChatResponse });
    } catch {
      setState({ kind: 'failed', message: 'Could not reach the server. Is it running?' });
    }
  }

  return (
    <form onSubmit={ask} className="flex w-full max-w-xl flex-col gap-3 text-left">
      <label htmlFor="question" className="text-sm font-medium">
        Ask the model anything
      </label>
      <textarea
        id="question"
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        maxLength={MAX_MESSAGE_LENGTH}
        rows={3}
        className="rounded-md border border-zinc-300 bg-white p-3 text-base dark:border-zinc-700 dark:bg-zinc-900"
        placeholder="For example: Explain a sticky note to a five-year-old"
      />
      <button
        type="submit"
        disabled={!canAsk}
        className="self-start rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
      >
        {waiting ? 'Thinking...' : 'Ask'}
      </button>

      <div aria-live="polite" className="min-h-6 text-sm">
        {waiting && (
          <p className="text-zinc-600 dark:text-zinc-400">
            The first answer is slow, because the model is being loaded into memory.
          </p>
        )}
        {state.kind === 'answered' && (
          <>
            <p className="whitespace-pre-wrap text-base">{state.reply.answer}</p>
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
              {state.reply.model} wrote {state.reply.tokens} tokens in{' '}
              {state.reply.seconds.toFixed(1)} s
            </p>
          </>
        )}
        {state.kind === 'failed' && (
          <p role="alert" className="text-red-600 dark:text-red-400">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
