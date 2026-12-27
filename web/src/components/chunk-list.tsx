import type { Chunk } from '@citebook/shared';

/**
 * Shows the chunks of a document, one after the other. The beginning of a chunk that repeats
 * the end of the one before it (the overlap) is highlighted, so you can see why it is there.
 */
export function ChunkList({ chunks }: { chunks: Chunk[] }) {
  return (
    <ol className="flex flex-col gap-2">
      {chunks.map((chunk, i) => {
        // The chunk's text is the document text from `start` to `end`, so the characters it
        // shares with the previous chunk are the first (previous end - start) ones.
        const repeated = i > 0 ? Math.max(0, chunks[i - 1].end - chunk.start) : 0;
        return (
          <li
            key={chunk.index}
            className="rounded-md border border-zinc-200 p-2 dark:border-zinc-800"
          >
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Chunk {chunk.index + 1} · characters {chunk.start} to {chunk.end}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm">
              {repeated > 0 && (
                <mark
                  title="These words are also at the end of the previous chunk"
                  className="bg-amber-200 text-inherit dark:bg-amber-900"
                >
                  {chunk.text.slice(0, repeated)}
                </mark>
              )}
              {chunk.text.slice(repeated)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
