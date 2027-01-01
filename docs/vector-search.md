# Searching by meaning with a database

In memory mode, Citebook compares your question with **every** chunk, one at a time. That is fine
for a few hundred chunks, and slow for millions.

A vector database keeps the number lists in a structure built for "find the nearest ones".

## An analogy

Imagine a library with books in random piles. To find the three books closest to your topic, you
would have to look at every pile. A library with shelves by topic lets you walk to the right
corner. The Atlas **vector search index** is that set of shelves, and the number lists
(embeddings) are what decides which shelf a chunk goes on.

## What the app asks Atlas

```
$vectorSearch: look at the chunks' "embedding", near this question's numbers, give me the best 4
```

Atlas looks at some candidates (`numCandidates`, 20 times the limit here) and returns the best
ones. Looking at more candidates is slower but more careful. It is a trade between speed and
accuracy, and with small data it hardly matters.

## The score, on paper

Atlas turns cosine into a number from 0 to 1 using `(1 + cosine) / 2`:

| Cosine (what you saw so far) | Atlas score |
| ---------------------------- | ----------- |
| 1 (same meaning)             | 1           |
| 0 (unrelated)                | 0.5         |
| -1 (opposite)                | 0           |

Citebook undoes this with `cosine = 2 * score - 1`, so the closeness on screen means the same in
both modes.

## Two stores, one interface

Both stores do the same six things (`add`, `list`, `get`, `remove`, `search`, `status`), so the
routes never know which one they talk to. That is also why the same tests describe both.
