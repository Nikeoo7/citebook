# Chunking: cutting a document into small pieces

Step 4 adds your own documents. The server cuts each one into small pieces called **chunks**. This
page explains why, and how the cutting works.

## Why not use the whole document?

Two reasons.

**1. The model's desk is small.** Remember the context window (the desk size)? The chat model can
only look at a few pages at once. A whole document might not fit.

**2. Search works better on small pieces.** Imagine a 20-page document, and you ask "what port does
the server use?". The answer is one sentence on page 14.

- If the **whole document** is one item, it is mostly about other things. A search for "port"
  would barely notice it.
- If page 14 is cut into **small pieces**, one of them is almost only about ports. Searching finds
  that piece easily.

Think of a **library**. Nobody searches by whole books. We look up a page, or even a paragraph.
Chunks are our paragraphs.

(Step 5 does the searching. Step 4 only makes the pieces.)

## How big should a chunk be?

| Too small (a few words)               | Too big (several pages)                 |
| ------------------------------------- | --------------------------------------- |
| Easy to find, but the meaning is lost | Has the meaning, but it is diluted      |
| "It was installed." What was?         | One chunk is about ten different things |
| Many tiny chunks to store and search  | May not fit on the model's desk         |

We use **500 characters**: a short paragraph, about 100 to 125 tokens. It is small enough for the
embedding model to read whole, and a few chunks fit on the chat model's desk.

## The problem with cutting: sentences on the border

If we cut every 500 characters like a bread knife, we cut through the middle of sentences:

```
...the server listens on port | 4200, and the web app on 3200...
        chunk 1 ends here ^   ^ chunk 2 starts here
```

Neither chunk has the full sentence "the server listens on port 4200". A search could miss it.

This is the same trouble as the **splitter from Step 3**, where a network chunk cut a line in half.
There we waited for the rest. Here we do the opposite: we **repeat** a little. Each chunk starts by
repeating the **end of the chunk before it**. That repeated part is the **overlap**. We use **80
characters**, about a dozen words.

## How a cut is chosen

The chunker does not cut at exactly 500. It looks for the nicest place to stop, in this order:

1. **End of a paragraph** (a blank line)
2. **End of a sentence** (`. ` or `! ` or `? `)
3. **End of a word** (a space)
4. If there is none (one huge word), cut at the limit.

It only looks in the **second half** of the window. Otherwise a paragraph break near the start would
give us a tiny chunk.

## Pencil and paper

To make it easy to follow, use tiny settings: chunks of at most **40** characters, overlap **12**.

The text:

```
Cats sleep a lot. Dogs chase balls. Birds sing at dawn. Fish swim in circles. Frogs jump high.
```

**Chunk 1**

1. Take a window of the first 40 characters: `Cats sleep a lot. Dogs chase balls. Bird`
2. Look in its second half for a stopping place. No paragraph end. A sentence end? Yes: `balls. `
3. Cut there. Chunk 1 is `Cats sleep a lot. Dogs chase balls.`

**Chunk 2**

1. Back up by the overlap: the chunk 1 cut was at 36, so we start at 36 - 12 = 24.
2. Position 24 is in the middle of the word `chase`. We do not start a chunk mid-word, so slide
   forward to the next word: `balls.`
3. Take a window from there, cut at the next sentence end: `balls. Birds sing at dawn.`

Notice `balls.` is in both chunks. That is the overlap. The real output of the chunker for this text:

| Chunk | Characters | Text                                  |
| ----- | ---------- | ------------------------------------- |
| 1     | 0 to 35    | `Cats sleep a lot. Dogs chase balls.` |
| 2     | 29 to 55   | `[balls.] Birds sing at dawn.`        |
| 3     | 47 to 77   | `[at dawn.] Fish swim in circles.`    |
| 4     | 66 to 94   | `[in circles.] Frogs jump high.`      |

(The words in `[ ]` are the overlap.)

The "characters" column matters: every chunk remembers **where it came from** in the document. In
Step 6, that is how an answer can point to its source.

## What the code promises

The tests check these promises on 60 different random texts:

- Every chunk is **exactly** a slice of the document (`text.slice(start, end)`).
- No chunk is longer than the limit.
- Chunks go forward: each starts and ends after the one before.
- **Nothing is lost**: every letter of the document is in at least one chunk.
- It always finishes (it can never loop forever).

## The server and the screen

- `POST /api/documents` with a title and text adds a document and cuts it right away.
- `GET /api/documents` lists them. `GET /api/documents/:id` shows one with all its chunks.
  `DELETE /api/documents/:id` removes it.
- Limits: 100,000 characters per document, 20 documents, titles up to 120 characters.
- On the page, **Your documents** lets you paste text or choose a `.txt` or `.md` file. **Show
  chunks** displays the pieces, with the overlap highlighted.

Documents live in the server's **memory** for now, so they vanish when it restarts. Step 5 moves them
into MongoDB.

## Try it

1. See the chunker work in the terminal:

   ```bash
   npm run chunks
   npm run chunks -- samples/about-corkboard.md --size 200 --overlap 40
   ```

   The overlap shows between `[[` and `]]`. Try other sizes. What happens with `--overlap 0`?

2. Run `npm run dev`, open http://localhost:3200, and add `samples/about-corkboard.md` with the
   file picker. Press **Show chunks** and find the highlighted overlaps.

3. Add the same file again. It becomes a second document. (Step 5 will have to deal with that.)

## Where the code is

| What                            | Where                                    |
| ------------------------------- | ---------------------------------------- |
| The chunker                     | `server/src/documents/chunker.ts`        |
| Keeping documents               | `server/src/documents/store.ts`          |
| The routes                      | `server/src/routes/documents.ts`         |
| The terminal demo               | `server/src/scripts/chunk-demo.ts`       |
| The panel on the page           | `web/src/components/documents-panel.tsx` |
| Chunks with highlighted overlap | `web/src/components/chunk-list.tsx`      |
