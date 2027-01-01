import { encodeEvent, type ChatStreamEvent } from '@citebook/shared';
import type { Response } from 'express';
import { explainOllamaError } from '../llm/explain.js';
import { OllamaError } from '../llm/ollama.js';

/** Sends a problem as an ordinary JSON error, with a status that fits. */
export function sendOllamaError(res: Response, error: OllamaError) {
  const { status, message } = explainOllamaError(error);
  res.status(status).json({ error: { message } });
}

/**
 * Sends a series of events to the browser, one JSON line each, as they are made.
 *
 * - Waits for the first event before sending anything, so an early problem can still be a normal
 *   error status (503, 502). Once the first byte is sent the status can no longer change, so a
 *   later problem arrives as an "error" line instead.
 * - When the browser goes away before the end (Stop, a closed tab) the signal fires, so whoever is
 *   writing the events can stop.
 *
 * `makeEvents` gets that signal and returns the events.
 */
export async function streamEvents(
  res: Response,
  makeEvents: (signal: AbortSignal) => AsyncIterable<ChatStreamEvent>,
) {
  // "close" fires when the connection ends. If the answer was not finished by then, the
  // browser left early, so tell the model to stop writing.
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });

  const iterator = makeEvents(controller.signal)[Symbol.asyncIterator]();
  try {
    let step = await iterator.next();
    if (controller.signal.aborted) return;

    res.status(200).set({
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no', // tells proxies such as nginx not to hold the pieces back
    });
    res.flushHeaders();

    while (!step.done) {
      res.write(encodeEvent(step.value));
      step = await iterator.next();
    }
    res.end();
  } catch (error) {
    if (!res.headersSent) {
      if (!(error instanceof OllamaError)) throw error; // a real bug: the error handler answers 500
      sendOllamaError(res, error);
      return;
    }
    // The answer had started. All we can do is end it with an "error" line.
    const message =
      error instanceof OllamaError ? explainOllamaError(error).message : 'Something went wrong.';
    if (!(error instanceof OllamaError)) console.error(error);
    res.write(encodeEvent({ type: 'error', message }));
    res.end();
  } finally {
    await iterator.return?.(); // lets the stream hang up on the model if it is still open
  }
}
