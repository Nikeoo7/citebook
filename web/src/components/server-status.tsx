'use client';

import { describeOllama, describeStorage, type HealthResponse } from '@citebook/shared';
import { useEffect, useState } from 'react';
import { SERVER_URL } from '@/lib/config';

type State =
  { kind: 'checking' } | { kind: 'offline' } | { kind: 'online'; health: HealthResponse };

/**
 * Asks the server's health route once and shows two things: is the server up, and are the models
 * on this computer ready? When something is missing, the exact fix is shown on screen.
 */
export function ServerStatus() {
  const [state, setState] = useState<State>({ kind: 'checking' });

  useEffect(() => {
    let active = true;
    fetch(`${SERVER_URL}/api/health`)
      .then(async (res): Promise<State> => {
        if (!res.ok) return { kind: 'offline' };
        return { kind: 'online', health: (await res.json()) as HealthResponse };
      })
      .catch((): State => ({ kind: 'offline' }))
      .then((result) => {
        if (active) setState(result);
      });
    return () => {
      active = false;
    };
  }, []);

  if (state.kind === 'checking') return <Line dot="bg-zinc-400" text="Checking the server..." />;
  if (state.kind === 'offline') {
    return <Line dot="bg-red-500" text="Server offline. Is it running? Try: npm run dev" />;
  }

  const models = state.health.ollama;
  const modelsReady = models.running && models.missing.length === 0;
  const storage = state.health.storage;
  const saved = storage.kind === 'mongodb' && storage.indexReady;
  return (
    <div className="flex flex-col items-center gap-2">
      <Line dot="bg-emerald-500" text="Server online" />
      <Line dot={modelsReady ? 'bg-emerald-500' : 'bg-amber-500'} text={describeOllama(models)} />
      <Line dot={saved ? 'bg-emerald-500' : 'bg-amber-500'} text={describeStorage(storage)} />
    </div>
  );
}

function Line({ dot, text }: { dot: string; text: string }) {
  return (
    <p
      role="status"
      className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <span className={`h-2.5 w-2.5 rounded-full ${dot}`} aria-hidden="true" />
      {text}
    </p>
  );
}
