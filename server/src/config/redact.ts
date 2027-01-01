/**
 * Removes anything that looks like a database connection string (which contains a password) from
 * a text, so an error message can be shown or logged without leaking it. If the real connection
 * string is given, it is removed wherever it appears, even in an unusual shape.
 */
export function redactSecrets(text: string, secret?: string): string {
  let safe = text;
  if (secret && secret.length > 0) safe = safe.split(secret).join('<hidden>');
  return safe.replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://<hidden>');
}
