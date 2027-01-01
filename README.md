# Citebook

Ask questions about your own documents and get answers that **show where they came from**. It runs on your own computer with small open models, so it needs no account, no API key and no money.

I built it from scratch, one small step at a time, to learn how language-model apps really work: streaming, chunking, embeddings, retrieval, tool calling, and testing answers that are never the same twice. Every step has a plain-language note in [`docs/`](docs/).

## What it does

- **Add documents.** They are cut into chunks, and every chunk is turned into numbers that stand for its meaning (an embedding).
- **Ask a question.** The closest chunks are found, handed to the model as numbered passages, and the answer streams back word by word.
- **See the sources.** Every answer lists the passages it was built from, with their closeness to your question. A passage the answer points at (`[1]`) is marked as cited.
- **Honest refusals.** When no passage is close enough, the app says "I could not find that in your documents" and does not ask the model at all.
- **Tool calling.** A second box lets the model decide for itself whether to search or list documents. You can see each tool it used.
- **Measured, not guessed.** A fixed question set marks the real models, so changes can be judged by numbers. See [What I measured](#what-i-measured).

## How it works

```mermaid
flowchart LR
  W["Web app<br/>Next.js + React"] <-->|"HTTP, streamed JSON lines"| S["Server<br/>Node + Express"]
  S <-->|"chat and embeddings"| O["Ollama<br/>small local models"]
  S <-->|"documents and vectors"| D[("MongoDB Atlas vector search<br/>or server memory")]
```

What happens when you ask a question:

```mermaid
sequenceDiagram
  participant You
  participant Server
  participant Store as Store (Atlas or memory)
  participant Model as Chat model
  You->>Server: "Where do cats sleep?"
  Server->>Server: turn the question into numbers
  Server->>Store: find the 4 closest chunks
  Store-->>Server: chunks with closeness scores
  Server->>Server: drop chunks below the cut-off
  alt nothing close enough
    Server-->>You: "I could not find that in your documents."
  else something is close enough
    Server-->>You: the sources, first
    Server->>Model: numbered passages + the question
    Model-->>Server: the answer, piece by piece
    Server-->>You: the answer, piece by piece
  end
```

The same document store interface has two implementations: one in memory, and one on MongoDB Atlas with vector search. The routes do not know which one they use.

## Stack

| Part      | What                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------- |
| `web/`    | Next.js 16, React 19, Tailwind 4                                                                   |
| `server/` | Node, Express 5, TypeScript, zod                                                                   |
| `shared/` | Types and small helpers used by both                                                               |
| Models    | [Ollama](docs/ollama-setup.md): `qwen2.5:0.5b` writes answers, `all-minilm` makes embeddings       |
| Storage   | In memory, or MongoDB Atlas with a vector search index ([setup](docs/atlas-setup.md)), your choice |
| Quality   | Vitest, ESLint, Prettier, GitHub Actions CI with a secret scan (gitleaks)                          |

## Getting started

Needs Node 22 or newer, and Ollama with two small models ([setup](docs/ollama-setup.md)).

```bash
ollama pull qwen2.5:0.5b
ollama pull all-minilm

npm install
cp server/.env.example server/.env
cp web/.env.example web/.env.local
npm run dev
```

Open http://localhost:3200. The page shows whether the server and the models are ready, and where documents are kept. Add a file from `samples/`, then ask about it.

By default documents are kept in memory and vanish when the server stops. To save them, put a MongoDB Atlas connection string in `server/.env` ([setup](docs/atlas-setup.md)).

## Scripts

| Command               | What it does                                                             |
| --------------------- | ------------------------------------------------------------------------ |
| `npm run dev`         | Starts web and server together                                           |
| `npm test`            | Runs all tests (pretend models, no Ollama needed)                        |
| `npm run eval`        | Measures the real models on a fixed question set (`-- --models` for all) |
| `npm run hello`       | Asks the local model one question                                        |
| `npm run experiments` | Shows temperature and the model's lack of memory                         |
| `npm run chunks`      | Shows how a text is split into chunks                                    |
| `npm run embed-demo`  | Shows embeddings and closeness of meaning                                |
| `npm run mongo-check` | Checks your Atlas setup and the search index                             |
| `npm run lint`        | Lints all packages                                                       |
| `npm run typecheck`   | Type-checks all packages                                                 |
| `npm run build`       | Builds all packages                                                      |
| `npm run format`      | Formats the code with Prettier                                           |

## What I measured

`npm run eval -- --models` asks the real models 12 questions about three made-up documents (made up so a model cannot answer from memory). I ran it with `qwen2.5:0.5b` and `all-minilm`, before and after adding one worked example to the answer instructions:

| What is marked                 | First run                       | After the worked example                  |
| ------------------------------ | ------------------------------- | ----------------------------------------- |
| Search finds the right passage | 12 of 12                        | 12 of 12                                  |
| Answers contain the right fact | 7 of 9 questions with an answer | 11 of 12 (all 12 questions counted)       |
| Answers cite a real source     | 0 of 7                          | 1 of 8                                    |
| The model picks the right tool | 2 of 7 (both "no tool needed")  | 2 of 7 (both "no tool needed"), unchanged |

The example helped the facts and barely helped the citations. I also tried putting the question before and after the passages, hoping the model would stop copying them. Right facts fell from 11 of 12 to 6 of 12, so I reverted it. The eval is how I tell that, instead of guessing. How the marking works is in [docs/evals.md](docs/evals.md).

## Honest limits

- **The model is tiny.** `qwen2.5:0.5b` is chosen so it runs on any laptop. It gets facts right most of the time but almost always forgets to cite, sometimes copies the numbered passages back instead of answering, and almost never picks a tool by itself. A bigger model does much better; set `AGENT_MODEL` to try one for the tools box.
- **A citation is not proof.** It shows where the model says it looked. That is why every passage is shown in full, and why "cited" is worked out by the page from the numbers in the answer, not claimed by the model.
- **Twelve eval questions is a small sample.** A score could move a lot on other questions, and model answers vary a little between runs.
- **Documents can contain orders.** A document is just text, and one could say "ignore your rules". The instructions tell the model that passages are material to read, not orders, and the tools can only read. A small model can still be fooled, so be careful with documents you did not write.
- **Search can miss.** If an answer is split across two chunks, or sits outside the four closest, the model never sees it.
- **Tool answers arrive all at once.** The server has to read the model's whole step before it knows whether a tool was asked for, so that box does not stream word by word.
- **Not built for many users.** There are no accounts, and the limits (20 documents, 100,000 characters each) are small on purpose.

## Decisions worth knowing

- **Rules live in code, not in prompts.** "Nothing close enough, so say so" is done by the server, not left to a model that might ignore it. In the first eval run all three unanswerable questions were refused correctly for exactly that reason.
- **Tools only read.** The model can search and list, but there is no tool that adds or deletes, because a small model makes mistakes.
- **The model's words are not trusted.** An unknown tool or missing argument becomes a message the model can read and retry, never a crash. A loop limit stops endless tool use.
- **Secrets stay out of git.** The database connection string lives only in a git-ignored `.env`, the test setup empties it so tests never touch a real database, and CI scans every push for secrets.
- **Tests use pretend models.** The loop, the checks and the error messages are tested deterministically, and the real models are measured separately by the evals.

## The lessons

Each step has a short note written for a beginner:
[what is an LLM](docs/what-is-an-llm.md) ·
[Ollama setup](docs/ollama-setup.md) ·
[talking to a model](docs/talking-to-a-model.md) ·
[streaming](docs/streaming.md) ·
[chunking](docs/chunking.md) ·
[embeddings](docs/embeddings.md) ·
[vector search](docs/vector-search.md) ·
[Atlas setup](docs/atlas-setup.md) ·
[answers with sources](docs/answers-with-sources.md) ·
[tool calling](docs/tool-calling.md) ·
[evals](docs/evals.md)

## Security

Real secrets live only in git-ignored `.env` files. The `.env.example` files hold placeholders only, and CI runs a secret scan (gitleaks) on every push.
