# Streaming: words that appear as they are written

In Step 2 you pressed Ask, waited, and the whole answer showed up at once. Now the words appear one
by one, like someone typing. The model is not any faster. You just stop staring at a blank screen.

## Why it feels faster

Think of a **kettle** and a **tap**.

- **Waiting for the whole answer** is a kettle: nothing comes out until it has all boiled.
- **Streaming** is a tap: water flows the moment you open it.

A small model writes about 10 to 30 tokens a second. A 150-token answer takes several seconds. With
streaming you start reading after the first second, and you can press **Stop** if it goes the wrong
way.

## How the pieces travel

The server sends the answer as **one line of JSON per piece**. A line is called an _event_:

```
{"type":"token","text":"A sticky"}
{"type":"token","text":" note is"}
{"type":"done","tokens":9,"seconds":1.5,"model":"qwen2.5:0.5b"}
```

There are three kinds of event:

| Event   | Meaning                                               |
| ------- | ----------------------------------------------------- |
| `token` | A new piece of the answer. Add it to the end.         |
| `done`  | The answer is finished. Comes with the numbers.       |
| `error` | Something broke after the answer had already started. |

The browser reads each line as it arrives and adds the text to the screen.

## The trick: lines can arrive cut in half

The network does not care about our lines. It may deliver `{"type":"to` first and `ken","text":"hi"}`
a moment later.

Imagine someone **reading you a long sentence over a bad phone line**, in random chunks. You do not
act on half a sentence. You keep what you heard and wait for the rest.

`createLineSplitter` in `shared/src/stream.ts` does exactly that. It keeps the unfinished part and
only hands out complete lines. It has tests that feed it one character at a time.

## Errors: before and after the first word

This is the part that is easy to get wrong.

An HTTP answer starts with a **status** (200 means OK, 503 means "service unavailable"). The status is
sent first, and **it cannot be changed afterwards**.

- **Problem before the first word** (Ollama is off, the model is missing, the question is empty):
  the server has not sent anything yet, so it answers with a normal error status (400, 503, 502) and
  a message saying what to do.
- **Problem after words have started** (the model crashes halfway): the status 200 is already gone.
  The server sends one last `error` event instead, and the screen keeps the words that arrived and
  shows the problem under them.

To make the first case possible, the server waits for the first piece from the model before it sends
anything.

## Stop

When you press **Stop**, the browser cancels its request. The server notices the connection closed
and **hangs up on Ollama too**, so the model stops writing instead of finishing an answer nobody
will read. Leaving the page does the same.

Why it matters: a small model on a laptop can only write one thing at a time. A forgotten answer
would keep it busy while you wait for the next one.

## Try it

```bash
npm run dev
```

Open http://localhost:3200 and ask something long, like "Explain how a bicycle works". Then:

1. Watch the words appear.
2. Ask it again and press **Stop** in the middle. The words so far stay, and it says "Stopped."
3. Stop Ollama (quit the app), then ask. You get the "Ollama is not running" message at once.

You can also look at the raw lines with curl (the `-N` means "do not hold the output back"):

```bash
curl -N -X POST http://localhost:4200/api/chat/stream \
  -H "Content-Type: application/json" \
  -d '{"message":"Say hello in five words"}'
```

## Where the code is

| What                                  | Where                                     |
| ------------------------------------- | ----------------------------------------- |
| The event shape and the line splitter | `shared/src/stream.ts`                    |
| Reading Ollama's stream               | `server/src/llm/ollama.ts` (`chatStream`) |
| The streaming route and Stop handling | `server/src/routes/chat.ts`               |
| Reading the stream in the browser     | `web/src/lib/read-chat-stream.ts`         |
| The chat box with the Stop button     | `web/src/components/chat-box.tsx`         |

The Step 2 route `POST /api/chat` (whole answer at once) still exists. It is simpler, and the scripts
and later tests use it.
