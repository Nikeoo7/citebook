# Saving documents in MongoDB Atlas

By default Citebook keeps documents in the server's memory, so they vanish when the server stops.
With MongoDB Atlas they are saved, and Atlas does the "which chunks mean something like this?"
search for you.

You can skip all of this and Citebook still works in memory-only mode.

## One-time setup

1. **Use a free (M0) cluster.** If you already have one for another project, reuse it. Citebook
   uses its own database, called `citebook`, so nothing is mixed up.
2. **Make a database user just for Citebook.** In Atlas: _Database Access_, then _Add New Database
   User_. Give it the privilege _Read and write to a specific database_ and pick `citebook`. Do not
   give it access to anything else.
3. **Allow your computer.** In _Network Access_, add your own IP address. Avoid "allow access from
   anywhere".
4. **Copy the connection string.** In _Database_, click _Connect_, then _Drivers_. Put the user's
   password into it yourself.
5. **Save it in `server/.env`** (this file is ignored by git):

   ```
   MONGODB_URI=<your connection string>
   ```

   Never paste this string into a chat, an issue, a README or any file that is committed. It
   contains a password.

6. **Check the setup:**

   ```
   npm run mongo-check
   ```

   It connects, creates the search index if needed, and tells you whether the index is ready. The
   first build takes a minute or two. Run it again until it says "ready".

7. **Start the app** with `npm run dev`. The status lines on the page say where documents are kept
   and whether search is ready.

## What gets saved

| Collection  | One row is...                                                               |
| ----------- | --------------------------------------------------------------------------- |
| `documents` | a document: id, title, size, date (the text itself is only kept as chunks)  |
| `chunks`    | a chunk: its text and place, the document it came from, and its 384 numbers |

The search index is called `chunk_embeddings`. It tells Atlas that `embedding` holds 384 numbers per
chunk and that closeness is measured with cosine.

## Good to know

- **A new index is not instant.** While it is being built, search finds nothing and the page says
  so. After that, a freshly added document can take a few seconds before search sees it.
- **Wrong index name means empty results, not an error.** That is how Atlas behaves, which is why
  `npm run mongo-check` exists.
- **Scores look the same as in memory mode.** Atlas reports cosine as a number from 0 to 1;
  Citebook converts it back so "1 means same meaning, 0 means unrelated" holds in both modes.
- **Tests never use Atlas.** They use a pretend database, and the test setup empties
  `MONGODB_URI` on purpose.
