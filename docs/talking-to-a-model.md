# Talking to a model from code (Step 2)

Step 1 proved the model runs. Step 2 puts it behind the server's own door: the web app sends a question to **our** server, and our server asks the model. The browser never talks to Ollama directly.

```
Browser  --POST /api/chat {message}-->  Citebook server  --POST /api/chat (messages)-->  Ollama
Browser  <--{answer, tokens, seconds}--  Citebook server  <--the model's answer----------  Ollama
```

Why go through our server? It is the place that will later add the documents (Step 6), check the input, hide technical errors and keep the model off the public internet.

## 1. A conversation is a list of messages

A model does not receive "a question". It receives a list of messages, each with a role:

| Role        | Who wrote it         | Example                                |
| ----------- | -------------------- | -------------------------------------- |
| `system`    | us, the app builders | "Answer in three short sentences."     |
| `user`      | the person           | "What is a sticky note?"               |
| `assistant` | the model, earlier   | "A sticky note is a small paper note." |

Think of the `system` message as a note pinned above the model's desk: it is read before every question. See `server/src/llm/prompts.ts`.

## 2. The model has no memory

After it answers, the model forgets everything. The next request starts from zero, like a goldfish with a notepad. If you want a conversation, **the app** keeps the history and sends all of it again every time.

You can watch this happen:

```bash
npm run experiments
```

Experiment 2 asks "What is my name?" twice: once alone (the model cannot know), and once with the earlier messages included.

This also explains something important for later: whatever we want the model to use, such as passages from your documents, must be put into the messages. If it is not on the desk, the model cannot see it.

## 3. Temperature: how adventurous is it?

The model picks each next token from a list of likely ones, a bit like rolling dice that are weighted towards the best choices.

- **Temperature 0:** always take the most likely one. Steady and repeatable. Good for answering from documents.
- **Higher (1 or more):** sometimes take a less likely one. More varied and more mistakes. Good for brainstorming names.

Experiment 1 asks for a goldfish name three times at temperature 0 and three times at 1.5. Citebook uses `0.2`.

## 4. Limits we set on purpose

- **Question length:** at most 2000 characters (`MAX_MESSAGE_LENGTH`). The model can only read a limited number of tokens at once, its context window.
- **Answer length:** at most 300 tokens (`maxTokens`). A safety stop, so a rambling small model cannot run for minutes.
- **Waiting time:** the server gives up after 2 minutes.

## 5. When things go wrong

| What happened                | What the person sees                                               | HTTP status |
| ---------------------------- | ------------------------------------------------------------------ | ----------- |
| Question empty or too long   | "Type a question first" / "Keep it under 2000..."                  | 400         |
| Ollama is not running        | "Ollama is not running. Open the Ollama app, or run: ollama serve" | 503         |
| The model is not downloaded  | "The model ... is not downloaded. Run: ollama pull ..."            | 503         |
| The model fails or times out | "The model could not answer. Please try again."                    | 502         |
| A bug in our code            | "Internal server error"                                            | 500         |

The technical detail is written to the server log, not sent to the browser.

## 6. Try it

```bash
npm run dev
```

Open http://localhost:3200, type a question and press **Ask**. The first answer is slow, because the model is loaded into memory first. You can also call the server directly:

```bash
curl -s http://localhost:4200/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message":"What is a sticky note?"}'
```

Ask it something about a document it has never seen and watch it answer anyway. That is the problem Steps 4 to 6 solve.
