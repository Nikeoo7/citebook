# Embeddings: searching by meaning

Step 4 cut your documents into chunks. Now we can **search** them, and not by exact words, but by
**meaning**. This page explains how.

## The problem with searching for words

Ctrl+F finds exact words. Suppose a document says:

> The server passes every change on to the other browsers.

and you ask: **"How do people see each other's edits?"**

There is almost no word in common (no "server", no "browsers"). Ctrl+F finds nothing, yet the
sentence is exactly the answer. We want a search that understands the two **mean** nearly the same.

## The idea: a map of meaning

Think of **GPS coordinates**. Two numbers (latitude and longitude) say where a place is, and places
that are close on the map are close in real life.

An **embedding model** does the same for text. It reads a piece of text and gives back a list of
numbers: the **coordinates of its meaning**. Texts with similar meaning get nearby coordinates.

- A map uses 2 numbers. Our model, `all-minilm`, uses **384 numbers** per text.
- We cannot picture 384 directions, but the math works exactly like on a flat map.
- The list of numbers is called an **embedding**, or a **vector**.

This model is not the chat model. It cannot write anything. It is tiny (46 MB), and its only job is
to turn text into coordinates.

## A toy map with two numbers

Imagine a map with only two directions:

- first number: how **animal-like** the word is
- second number: how **machine-like** it is

| Word   | Animal-like | Machine-like |
| ------ | ----------- | ------------ |
| cat    | 0.9         | 0.1          |
| kitten | 0.8         | 0.3          |
| puppy  | 0.7         | 0.4          |
| car    | 0.1         | 0.9          |

Draw each word as an **arrow** from the middle of the map. "cat", "kitten" and "puppy" all point
mostly to the animal side. "car" points the other way.

## Measuring closeness: the angle between arrows

To compare two meanings we look at the **angle between their arrows**. A small angle means they
point almost the same way, so they mean something similar. This measure is called **cosine
similarity**:

- **1**: pointing exactly the same way (the same meaning)
- **around 0**: at a right angle (unrelated)
- **-1**: pointing opposite ways

Let us measure **puppy** against **cat**, on paper:

1. Multiply the numbers in the same positions and add them up: 0.7 × 0.9 + 0.4 × 0.1 = 0.63 + 0.04 = **0.67**
2. Find the length of each arrow: puppy = √(0.7² + 0.4²) = **0.81**, cat = √(0.9² + 0.1²) = **0.91**
3. Divide: 0.67 ÷ (0.81 × 0.91) = **0.92**

Doing the same for every word, with "puppy" as the search:

| Compared with | Closeness |
| ------------- | --------- |
| kitten        | 0.99      |
| cat           | 0.92      |
| car           | 0.59      |

Search "puppy" and the ranking is kitten, cat, car. That is the whole idea. The real model does the
same with 384 numbers, and the code for it is only a few lines (`server/src/search/vectors.ts`).

Why the angle and not the distance? The **length** of an arrow does not tell us the meaning, only
its **direction** does. A long text and a short text about cats should still match.

## What happens when you add a document

1. The text is cut into chunks (Step 4).
2. Each chunk is sent to the embedding model, which gives back its 384 numbers. (16 chunks at a time,
   to keep memory use low.)
3. The server keeps each chunk **together with its numbers**.

If Ollama is off, or `all-minilm` is not downloaded, adding a document fails with a message telling
you the command to run, and **nothing is half-saved**.

## What happens when you search

1. Your search text is turned into 384 numbers, by **the same model**.
2. The server compares those numbers with every chunk's numbers (cosine similarity).
3. It sorts them and gives back the closest few, with the document and position they came from.

**The same model must be used on both sides.** Coordinates from two different maps cannot be
compared. If we ever switch embedding models, every chunk has to be embedded again. The code checks
that every answer has exactly 384 numbers, so a mix-up is caught instead of giving strange results.

## Is comparing with every chunk too slow?

Not for us. The app keeps at most 20 documents, so about 5,000 chunks at the very most. Comparing 5,000
lists of 384 numbers is a blink. The numbers take about 3 KB per chunk, so under 15 MB in all.

For millions of chunks you need a **vector database** that finds the nearest ones without looking at
everything. That is what MongoDB Atlas Vector Search does, and it is the next part of this step.

## Honest limits

- **Something is always "closest".** Search for "volcano" and you still get 4 results, just with low
  closeness. A score by itself does not say "this is a good answer". Compare the scores of one search
  with each other, and treat low ones with suspicion.
- **Scores are not percentages.** 0.6 might be a great match for one model and a poor one for
  another. Real unrelated text rarely scores 0.
- **It matches topic, not detail.** "The server is up" and "The server is not up" talk about the same
  thing, so they land close together. Embeddings are weak with negation, exact numbers, names and
  codes.
- **A tiny model.** `all-minilm` is fast and small, not clever.

This is why Step 6 shows the **sources** of every answer: you can check them.

## Try it

1. See real embeddings in the terminal (needs Ollama with `all-minilm`):

   ```bash
   npm run embed-demo
   ```

   It prints the first numbers of one embedding, how close four sentences are to each other, and a
   ranking for the search "a small pet resting". You should see the two cat sentences closest to
   each other, and closest to the search, with the car and the stock market lower.

2. Run `npm run dev` and add `samples/about-corkboard.md`. Adding it is a little slow the first time
   (the embedding model is loading).

3. In **Search by meaning**, try questions that use **different words** from the document:
   - `how do two people edit without overwriting each other?`
   - `why isn't the app online?`
   - `how is it checked that everyone sees the same board?`

   Check whether the best result is the passage you expected. Try a silly search like `chocolate cake recipe` too, and look at the closeness.

## Where the code is

| What                                    | Where                                 |
| --------------------------------------- | ------------------------------------- |
| Asking Ollama for embeddings            | `server/src/llm/ollama.ts` (`embed`)  |
| Closeness of two vectors                | `server/src/search/vectors.ts`        |
| Chunk, embed, then store                | `server/src/documents/ingest.ts`      |
| Keeping vectors and finding the nearest | `server/src/documents/store.ts`       |
| The search route                        | `server/src/routes/search.ts`         |
| The search box                          | `web/src/components/search-panel.tsx` |
| The terminal demo                       | `server/src/scripts/embed-demo.ts`    |
