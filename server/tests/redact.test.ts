import { describe, expect, it } from 'vitest';
import { redactSecrets } from '../src/config/redact';

describe('redactSecrets', () => {
  it('hides anything shaped like a MongoDB connection string', () => {
    // Built from pieces, so no secret-scanner mistakes this made-up example for a real one.
    const fakeAddress = [
      'mongodb',
      '+srv://',
      'someone',
      ':',
      'hunter2',
      '@cluster.example.net/db',
    ].join('');
    const text = `failed to connect to ${fakeAddress}?x=1 now`;
    const safe = redactSecrets(text);
    expect(safe).not.toContain('hunter2');
    expect(safe).toContain('mongodb://<hidden>');
    expect(safe).toContain('now');
  });

  it('hides the exact secret it is given, wherever it appears', () => {
    expect(redactSecrets('bad auth for s3cr3t-value', 's3cr3t-value')).toBe(
      'bad auth for <hidden>',
    );
  });

  it('leaves ordinary messages alone', () => {
    expect(redactSecrets('Server selection timed out')).toBe('Server selection timed out');
  });
});
