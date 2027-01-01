'use client';

import { MAX_MESSAGE_LENGTH, type ChatRequest, type Source } from '@citebook/shared';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { SERVER_URL } from '@/lib/config';
import { readChatStream } from '@/lib/read-chat-stream';
import { SourceList } from './source-list';
import { ToolCallList, type ToolUse } from './tool-call-list';

interface Stats {
  tokens: number;
  seconds: number;
  model: string;
}

type State =
  | { kind: 'idle' }
  /** Asked, but not a single word has arrived yet (the model is loading or thinking). */
  | { kind: 'waiting' }
  /** Words are arriving. */
  | { kind: 'writing'; text: string }
  /** Finished. */
  | { kind: 'answered'; text: string; stats: Stats }
  /** The person pressed Stop. Whatever had arrived stays on screen. */
  | { kind: 'stopped'; text: string }
  /** Something went wrong. `text` is whatever had arrived before it did. */
  | { kind: 'failed'; message: string; text: string };

interface ChatBoxProps {
  /** Which route answers: plain chat, or an answer built from the documents. */
  endpoint?: '/api/chat/stream' | '/api/ask/stream' | '/api/agent/stream';
  label?: string;
  placeholder?: string;
}

/**
 * A question box where the answer appears word by word, as the model writes it.
 * Press Stop to end it early. When the answer is built from documents, the passages it came from
 * are shown under it.
 */
export function ChatBox({
  endpoint = '/api/chat/stream',
  label = 'Ask the model anything',
  placeholder = 'For example: Explain a sticky note to a five-year-old',
}: ChatBoxProps) {
  const questionId = useId();
  const [question, setQuestion] = useState('');
  const [sources, setSources] = useState<Source[]>([]);
  const [toolCalls, setToolCalls] = useState<ToolUse[]>([]);
  const [state, setState] = useState<State>({ kind: 'idle' });
  // Lets us cancel the request in progress (the Stop button, or leaving the page).
  const controllerRef = useRef<AbortController | null>(null);

  const busy = state.kind === 'waiting' || state.kind === 'writing';
  const canAsk = question.trim().length > 0 && !busy;

  // Leaving the page in the middle of an answer should also stop the model.
  useEffect(() => () => controllerRef.current?.abort(), []);

  async function ask(event: FormEvent) {
    event.preventDefault();
    if (!canAsk) return;

    const controller = new AbortController();
    controllerRef.current = controller;
    setSources([]);
    setToolCalls([]);
    setState({ kind: 'waiting' });

    // What has arrived so far. Kept here (not only in state) so Stop and errors can keep it.
    let text = '';
    try {
      const body: ChatRequest = { message: question };
      const res = await fetch(`${SERVER_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        // Problems found before the answer starts come as a normal JSON error.
        const data = await res.json().catch(() => null);
        setState({
          kind: 'failed',
          message: data?.error?.message ?? 'Something went wrong.',
          text,
        });
        return;
      }

      for await (const piece of readChatStream(res.body)) {
        if (piece.type === 'tool') {
          const { name, arguments: args, result } = piece;
          setToolCalls((calls) => [...calls, { name, arguments: args, result }]);
        } else if (piece.type === 'sources') {
          setSources(piece.sources);
        } else if (piece.type === 'token') {
          text += piece.text;
          setState({ kind: 'writing', text });
        } else if (piece.type === 'done') {
          const { tokens, seconds, model } = piece;
          setState({ kind: 'answered', text, stats: { tokens, seconds, model } });
          return;
        } else if (piece.type === 'error') {
          setState({ kind: 'failed', message: piece.message, text });
          return;
        }
      }
      // The connection closed without a "done" line.
      setState({ kind: 'failed', message: 'The answer was cut off. Please try again.', text });
    } catch {
      if (controller.signal.aborted) {
        setState({ kind: 'stopped', text });
      } else {
        setState({
          kind: 'failed',
          message: text
            ? 'The connection was lost in the middle of the answer.'
            : 'Could not reach the server. Is it running?',
          text,
        });
      }
    }
  }

  function stop() {
    controllerRef.current?.abort();
  }

  const shownText = 'text' in state ? state.text : '';

  return (
    <form onSubmit={ask} className="flex w-full max-w-xl flex-col gap-3 text-left">
      <label htmlFor={questionId} className="text-sm font-medium">
        {label}
      </label>
      <textarea
        id={questionId}
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        maxLength={MAX_MESSAGE_LENGTH}
        rows={3}
        className="rounded-md border border-zinc-300 bg-white p-3 text-base dark:border-zinc-700 dark:bg-zinc-900"
        placeholder={placeholder}
      />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!canAsk}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Ask
        </button>
        {busy && (
          <button
            type="button"
            onClick={stop}
            className="rounded-md border border-zinc-400 px-4 py-2 text-sm font-medium"
          >
            Stop
          </button>
        )}
      </div>

      {/* "polite": a screen reader waits for a pause instead of interrupting itself every word. */}
      <div aria-live="polite" className="min-h-6 text-sm">
        <ToolCallList calls={toolCalls} />
        {state.kind === 'waiting' && (
          <p className="text-zinc-600 dark:text-zinc-400">
            Thinking... the first answer is slow, because the model is being loaded into memory.
          </p>
        )}
        {shownText !== '' && <p className="whitespace-pre-wrap text-base">{shownText}</p>}
        {/* A fixed sentence (nothing found) is not written by a model, so there are no numbers to show. */}
        {state.kind === 'answered' && state.stats.tokens > 0 && (
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
            {state.stats.model} wrote {state.stats.tokens} tokens in{' '}
            {state.stats.seconds.toFixed(1)} s
          </p>
        )}
        {state.kind === 'stopped' && (
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Stopped.</p>
        )}
        <SourceList sources={sources} answer={shownText} />
      </div>
      {state.kind === 'failed' && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.message}
        </p>
      )}
    </form>
  );
}
