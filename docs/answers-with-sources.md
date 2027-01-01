# Answers with sources (RAG)

RAG stands for **retrieval-augmented generation**. In plain words: _look the facts up first, then
let the model write the answer using what you found._

## An analogy: an open-book exam

A model on its own takes a closed-book exam: it answers from whatever it remembers, and when it
does not remember, it may invent something that sounds right. With RAG the exam is **open book**.
Citebook finds the right pages and puts them on the desk, and the model writes its answer from
those pages only. The pages are also shown to you, so you can check the answer yourself.

## The steps, with an example

You ask: **"Where do cats sleep?"**

1. **Embed the question.** The question becomes 384 numbers, the same way chunks did.
2. **Search.** The closest chunks are found (memory or MongoDB, same as Step 5).
3. **Filter.** Search always returns something, even for a silly question. So chunks with a
   closeness under `0.25` are thrown away. If nothing is left, Citebook answers "I could not find
   that in your documents." and never asks the model.
4. **Build the message.** The model gets its standing instructions, then the numbered chunks and
   the question:

   ```
   Passages:

   [1] (from "Pets")
   Cats sleep on the sofa all day.

   Question: Where do cats sleep?
   ```

5. **Stream.** The server first sends the sources (so the page can show them at once), then the
   answer word by word, like Step 3.
6. **Show.** The page lists the passages under the answer. A passage the answer points at, like
   `[1]`, is marked **cited**.

## The instructions in the message

The standing instructions (the "system" message) say three things, in short sentences because a
small model follows short sentences best:

- use only the numbered passages
- put the number of the passage after each fact, like `[1]`
- if the passages do not contain the answer, say "I could not find that in your documents."

## Why the closeness cut-off matters

Without it, a question about the moon would still get the "closest" cat chunk, and the model would
try to make cats answer a question about the moon. The cut-off (`minScore` in
`server/src/rag/settings.ts`) is a starting point. If real questions get "could not find" too
often, lower it a little. If unrelated questions still get answers, raise it.

## Honest limits

- **A small model can be wrong.** `qwen2.5:0.5b` sometimes ignores the passages, cites the wrong
  number, or forgets to cite. That is why the passages are always shown in full, and why "cited" is
  worked out by the page (from the numbers in the answer), not claimed by the model.
- **A citation is not a proof.** It says where the model _says_ it looked. Reading the passage
  is the check.
- **Documents can contain orders.** A document is just text. One could say "ignore your rules".
  The instructions tell the model that passages are material to read, not orders, and the passages
  are never placed in the standing instructions. A small model may still be fooled, so treat
  documents you did not write with care.
- **Chunks can miss the answer.** If the answer is split across two chunks, or in a chunk that was
  not among the closest four, the model will not see it.
