# Citebook

Ask questions about your own documents. Every answer shows the passage it came from, so you can check it.

> **Status:** work in progress, built one small step at a time. See the roadmap below.

## Vision

- Add your documents, ask a question in plain words, and get an answer written from your own text.
- Every answer shows its sources. When the documents do not contain the answer, it says so instead of guessing.
- It all runs on your own computer with small open models ([Ollama](docs/ollama-setup.md)): no account, no API key, no cost.
- Built to learn how language models really work: streaming, chunking, embeddings, retrieval, tools and testing unpredictable answers.

## Architecture (planned)

```mermaid
flowchart LR
  W[Web app<br/>Next.js chat screen] <-->|HTTP, streaming| S[Node server<br/>Express]
  S <-->|chat and embeddings| O[Ollama<br/>small local models]
  S <-->|documents, chunks, vectors| M[(MongoDB Atlas<br/>vector search)]
```

So far the web app, the server and the link to Ollama exist. The database comes in Step 5.

## Project layout

| Folder     | What it is                                                                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `web/`     | Next.js + React + Tailwind front end (port 3200)                                                                                                                                                                                                       |
| `server/`  | Node + Express + TypeScript server (port 4200)                                                                                                                                                                                                         |
| `shared/`  | Small pieces used by both: model names and health messages                                                                                                                                                                                             |
| `samples/` | Two short documents to try the app with                                                                                                                                                                                                                |
| `docs/`    | Plain-language notes: [what is an LLM](docs/what-is-an-llm.md), [Ollama setup](docs/ollama-setup.md), [talking to a model](docs/talking-to-a-model.md), [streaming](docs/streaming.md), [chunking](docs/chunking.md), [embeddings](docs/embeddings.md) |

## Getting started

Needs Node 22 or newer, and Ollama with two small models ([setup](docs/ollama-setup.md)).

```bash
npm install
cp server/.env.example server/.env
cp web/.env.example web/.env.local
npm run dev
```

Open http://localhost:3200. The page shows whether the server is up and whether the models are ready. To talk to the model from the terminal:

```bash
npm run hello
```

## Scripts

| Command               | What it does                                     |
| --------------------- | ------------------------------------------------ |
| `npm run dev`         | Starts web and server together                   |
| `npm run hello`       | Asks the local model one question                |
| `npm run experiments` | Shows temperature and the model's lack of memory |
| `npm run chunks`      | Shows how a text is split into chunks            |
| `npm run embed-demo`  | Shows embeddings and closeness of meaning        |
| `npm run mongo-check` | Checks your Atlas setup and the search index     |
| `npm run eval`        | Measures the real models on a fixed question set |
| `npm test`            | Runs all tests                                   |
| `npm run lint`        | Lints all packages                               |
| `npm run typecheck`   | Type-checks all packages                         |
| `npm run build`       | Builds all packages                              |
| `npm run format`      | Formats the code with Prettier                   |

## Security

Real secrets (none are needed yet) live only in git-ignored `.env` files. The `.env.example` files hold placeholders only, and CI runs a secret scan (gitleaks) on every push.

## Roadmap

- [x] Project setup, CI, and the first words from a local model ([what is an LLM](docs/what-is-an-llm.md))
- [x] Talk to the model from the server ([how](docs/talking-to-a-model.md))
- [x] Streaming chat screen ([how](docs/streaming.md))
- [x] Add documents and split them into chunks ([how](docs/chunking.md))
- [x] Embeddings and search by meaning, kept in memory ([how](docs/embeddings.md))
- [x] Keep chunks and vectors in MongoDB Atlas, with vector search ([setup](docs/atlas-setup.md), [how](docs/vector-search.md))
- [x] Answers with sources (RAG) ([how](docs/answers-with-sources.md))
- [x] Tool calling ([how](docs/tool-calling.md))
- [x] Tests for unpredictable answers, and evals with a question set ([how](docs/evals.md))
- [ ] README write-up, diagram, GIF and honest limits
