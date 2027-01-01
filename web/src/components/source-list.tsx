import { citedNumbers, type Source } from '@citebook/shared';

/**
 * The passages an answer was built from, numbered like the [1], [2] in the answer. A passage the
 * answer points at is marked "cited"; the others were given to the model but not used in the
 * answer. A small model sometimes cites wrongly or not at all, so the passages are always shown
 * in full: checking the answer is then a matter of reading, not of trusting.
 */
export function SourceList({ sources, answer }: { sources: Source[]; answer: string }) {
  if (sources.length === 0) return null;
  const cited = new Set(citedNumbers(answer, sources));

  return (
    <section aria-label="Sources" className="mt-4 flex flex-col gap-2">
      <h3 className="text-sm font-medium">Sources</h3>
      <ol className="flex flex-col gap-2">
        {sources.map((source) => (
          <li
            key={source.number}
            className="rounded-md border border-zinc-200 p-3 text-sm dark:border-zinc-800"
          >
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-600 dark:text-zinc-400">
              <span className="font-semibold">[{source.number}]</span>
              <span>{source.documentTitle}</span>
              <span>closeness {source.score.toFixed(2)}</span>
              {cited.has(source.number) && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">
                  cited
                </span>
              )}
            </p>
            <p className="mt-1 whitespace-pre-wrap">{source.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
