# What is an LLM? (in plain words)

## 1. It is autocomplete

On your phone, you type "See you" and it suggests "tomorrow". It learned that from a lot of text.

A **large language model (LLM)** is the same idea, trained on far more text, and good enough to continue a whole conversation instead of one word. You give it some text (the **prompt**). It writes what is most likely to come next, one small piece at a time, until it decides to stop.

It does not look anything up. It does not "know" things the way a database does. It continues text in a way that sounds right. Usually that is also right, and sometimes it is confidently wrong.

## 2. Tokens: the small pieces

Models do not read letters or whole words. They read **tokens**, small pieces of words:

```
"unbelievable"  ->  "un" + "believ" + "able"      (3 tokens)
"cat"           ->  "cat"                          (1 token)
```

Why you will care:

- A model's speed is measured in tokens per second.
- A model can only read a limited number of tokens at once (its **context window**). Think of it as the size of its desk: whatever does not fit on the desk, it cannot see.

## 3. Big and small models

A model is millions or billions of tiny adjustable numbers (**parameters**), like dials. More dials usually means a cleverer model, and more memory and time to run it.

| Model          | Size                             | In real life                                    |
| -------------- | -------------------------------- | ----------------------------------------------- |
| `qwen2.5:0.5b` | 0.5 billion                      | A very small helper. Fast, plain, error-prone   |
| Hosted giants  | Hundreds of billions (estimated) | Much cleverer, run in a data center, cost money |

We use the small one on purpose. It runs on your laptop, costs nothing, and its mistakes teach you why the techniques in later steps exist.

## 4. Its desk is empty of your stuff

The model was trained on public text. It has never seen your documents. If you ask about them, it will guess, and it guesses fluently.

The fix is simple and is the whole point of this project:

1. Find the few passages in your documents that are about the question.
2. Put those passages on the model's desk (in the prompt).
3. Tell it: "Answer only from these passages. If the answer is not there, say you don't know."

This is called **RAG** (retrieval-augmented generation). It is a long name for "look it up first, then answer". Steps 4 to 6 build it.

## 5. Two kinds of model in this project

- **Chat model** (`qwen2.5:0.5b`): writes text. This is the autocomplete one.
- **Embedding model** (`all-minilm`): reads text and gives back a list of numbers that captures its meaning. Two texts with similar meaning get similar numbers, so "find passages about the question" becomes "find the closest numbers". Step 5 builds this.

## 6. What you can do after Step 1

```bash
npm run hello
npm run hello -- "Explain a sticky note to a five-year-old"
```

Try asking it something about a document it has never seen, and notice how sure it sounds. That is the problem the rest of the project solves.
