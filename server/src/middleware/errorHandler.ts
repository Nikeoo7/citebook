import type { ErrorRequestHandler } from 'express';

// Express recognises an error handler by its 4 parameters, so _next must stay.
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // The body reader marks problems that are the sender's fault (broken JSON, too big) with a
  // 4xx status. Those get a short, safe explanation instead of a "server broke" answer.
  const status = typeof err?.status === 'number' ? err.status : 500;
  if (status >= 400 && status < 500) {
    const message =
      status === 413
        ? 'That is too big to send. Try a shorter text.'
        : 'The request could not be read. Send valid JSON.';
    res.status(status).json({ error: { message } });
    return;
  }

  console.error(err);
  res.status(500).json({ error: { message: 'Internal server error' } });
};
