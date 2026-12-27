# How Citebook works

Citebook answers questions about your own documents, and shows the passages the answer came from so you can check it.

## Everything runs on your computer

Citebook uses Ollama to run two small models locally. The chat model is qwen2.5:0.5b, which needs about half a gigabyte of memory. The embedding model is all-minilm, which is only about 46 megabytes. No account, API key or payment card is needed.

The web app runs on port 3200, the server on port 4200, and Ollama listens on port 11434.

## Streaming

The model writes one token at a time, and the server passes each piece on straight away instead of waiting for the whole answer. The server sends one line of JSON per piece. A line is a token, a done message with the totals, or an error. The browser reads the lines as they arrive and adds the words to the screen. Pressing Stop closes the connection, and the server then hangs up on Ollama so the model stops writing.

## Chunks

A document is split into chunks before anything else happens. A chunk holds at most 500 characters, which is a short paragraph. Each chunk repeats the last 80 characters of the chunk before it, so a sentence that falls on the border is still whole in at least one chunk. The splitter prefers to cut at the end of a paragraph, then at the end of a sentence, then between two words.

## Finding the right chunks

Each chunk will be turned into an embedding, a list of numbers that captures its meaning. A question is turned into an embedding too, and the chunks with the closest numbers are the passages most likely to contain the answer. They are stored in MongoDB Atlas, which can search by meaning.

## Honest limits

The chat model is very small. It can misunderstand a passage, miss details or make something up, which is why every answer lists its sources. Until documents are stored in the database, they are kept in the server's memory and disappear when it restarts. A document can have at most 100,000 characters, and the app keeps at most 20 documents.
