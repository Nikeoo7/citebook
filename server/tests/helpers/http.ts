import type { AddressInfo } from 'node:net';
import { parseEventLine } from '@citebook/shared';
import type { Express } from 'express';

/** Runs the app on a real port for the duration of a test, so the browser's side can be played too. */
export async function withServer<T>(app: Express, run: (base: string) => Promise<T>): Promise<T> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    return await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

/** Reads a whole streamed answer into its events. */
export async function eventsOf(res: Response) {
  const lines = (await res.text()).split('\n').filter((line) => line !== '');
  return lines.map((line) => parseEventLine(line));
}

export async function waitUntil(condition: () => boolean, what: string) {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
