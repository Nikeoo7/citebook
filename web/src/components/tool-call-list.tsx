/** One tool the model asked for, as the server reports it. */
export interface ToolUse {
  name: string;
  arguments: Record<string, unknown>;
  result: string;
}

/** `query: "cats"`, or "no arguments". */
function describeArguments(args: Record<string, unknown>): string {
  const parts = Object.entries(args).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  return parts.length > 0 ? parts.join(', ') : 'no arguments';
}

/**
 * What the model did before answering: each tool it asked for, what it asked with, and what came
 * back. A small model sometimes picks the wrong tool or searches for odd words, so this is shown
 * rather than hidden: you can see why an answer looks the way it does.
 */
export function ToolCallList({ calls }: { calls: ToolUse[] }) {
  if (calls.length === 0) return null;

  return (
    <section aria-label="Tools used" className="mb-3 flex flex-col gap-1">
      <h3 className="text-sm font-medium">Tools the model used</h3>
      <ol className="flex flex-col gap-1">
        {calls.map((call, index) => (
          <li
            key={index}
            className="rounded-md bg-zinc-100 px-3 py-1.5 font-mono text-xs dark:bg-zinc-900"
          >
            <span className="font-semibold">{call.name}</span> ({describeArguments(call.arguments)}){' '}
            &rarr; {call.result}
          </li>
        ))}
      </ol>
    </section>
  );
}
