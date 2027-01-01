import { ChatBox } from '@/components/chat-box';
import { DocumentsPanel } from '@/components/documents-panel';
import { SearchPanel } from '@/components/search-panel';
import { ServerStatus } from '@/components/server-status';

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-10 px-4 py-24 text-center">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Citebook</h1>
      <p className="max-w-xl text-lg text-zinc-600 dark:text-zinc-400">
        Ask questions about your own documents. Every answer shows the passage it came from, so you
        can check it.
      </p>
      <ServerStatus />
      <DocumentsPanel />
      <ChatBox
        endpoint="/api/ask/stream"
        label="Ask your documents"
        placeholder="For example: Where do cats sleep?"
      />
      <ChatBox
        endpoint="/api/agent/stream"
        label="Ask with tools (the model decides when to search)"
        placeholder="For example: Which documents do I have?"
      />
      <SearchPanel />
      <ChatBox />
    </main>
  );
}
