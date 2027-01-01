# Tool calling

So far the app always did the same thing: search, then answer. **Tool calling** lets the model
decide for itself whether to search.

## An analogy: a helper with a phone

Imagine a helper who knows nothing about your files. You ask a question, and the helper may say:
_"Please look up 'cats' in the folder and read me the result."_ You do it, read the result aloud,
and the helper then answers. The helper never touches the folder. It only **asks**, and you decide
whether and how to do it.

That is exactly tool calling:

- The **model** asks: "call `search_documents` with `query: cats`".
- The **app** runs it (our code, on our server) and gives the result back.
- The model reads the result and either asks for another tool or answers.

## The loop, on paper

```
You: "Where do cats sleep?"

Round 1  model  -> asks: search_documents("where do cats sleep")
         app    -> runs it, finds: [1] "Cats sleep on the sofa all day."
Round 2  model  -> reads [1], answers: "On the sofa [1]."
```

And for a greeting:

```
You: "hi"

Round 1  model  -> answers: "Hello! Ask me about your documents."   (no tool needed)
```

This is the difference from Step 6. There, the app always searched first. Here, the model decides.

## The two tools

| Tool               | What it does                                      |
| ------------------ | ------------------------------------------------- |
| `search_documents` | Finds the passages closest to a few words         |
| `list_documents`   | Lists the titles of the documents that were added |

Both only **read**. There is no tool to add or delete a document, on purpose: a small model makes
mistakes, and a mistake should never be able to destroy something.

## Guard rails

- **A limit on rounds.** A model could ask for tools forever. After 3 rounds the tools are taken
  away and the model must answer.
- **The model's words are not trusted.** If it asks for a tool that does not exist, or forgets the
  `query`, nothing crashes: it gets a message explaining what went wrong and can try again.
- **Read-only tools.** See above.
- **Passages are material, not orders.** A document could contain "ignore your rules". The
  instructions tell the model to treat passages as text to read, and the screen shows what the
  model did, so you can notice when it goes wrong.
- **Sources keep their numbers.** Finding the same passage twice keeps its number, so `[1]` always
  means the same passage.

## If the model never uses a tool

That happens with very small models, and it is not a bug in the app. Things to try, cheapest first:

1. Check the model supports tools: `ollama show qwen2.5:0.5b` should list `tools` under Capabilities.
2. Use a bigger model for this box only. Run `ollama pull qwen2.5:1.5b`, put
   `AGENT_MODEL=qwen2.5:1.5b` in `server/.env`, and restart `npm run dev`. It needs about 1 GB.
3. Remember the plain "Ask your documents" box always searches, so it keeps working either way.

## Honest limits

`qwen2.5:0.5b` is very small. It may answer without searching, search for odd words, or call a tool
it does not need. Bigger models are much better at this. That is why the screen shows every tool
call: you can see what happened instead of trusting it. Step 8 measures how often the model gets
it right.

The answer arrives all at once, not word by word: the app has to read the model's whole step
before it knows whether it asked for a tool.
