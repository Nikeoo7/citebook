# Setting up Ollama (the program that runs the models)

Ollama is a small program that downloads language models and runs them on **your own computer**. Citebook talks to it over plain HTTP at `http://localhost:11434`. No account, no key, no cost.

Think of it like a local web server, except the "pages" it serves are model answers.

## Install (macOS)

1. Download the app from **ollama.com** (the official site) and open it. A small icon appears in the menu bar, which means Ollama is running.
2. Or, with Homebrew: `brew install ollama`, then start it with `ollama serve`.

## Download the two small models

```bash
ollama pull qwen2.5:0.5b
ollama pull all-minilm
```

| Model          | Job                               | Size on disk | Memory while running (roughly) |
| -------------- | --------------------------------- | ------------ | ------------------------------ |
| `qwen2.5:0.5b` | Writes the answers                | about 0.4 GB | about 0.5 GB                   |
| `all-minilm`   | Turns text into "meaning numbers" | about 46 MB  | well under 0.5 GB              |

Sizes are approximate and depend on your computer. Ollama loads a model when it is asked something and lets it go again after a few minutes of silence, so the rest of the time it uses almost nothing.

## Check that it works

```bash
ollama list                              # both models should be listed
curl http://localhost:11434/api/tags     # Ollama answers with a short list in JSON
npm run hello                            # asks the model a question (from the Citebook folder)
```

The Citebook home page also shows a line saying whether the models are ready, and the exact command to run if one is missing.

## Good to know

- The first answer is slow, because the model is loaded into memory first. Later ones are quick.
- By default Ollama only listens on your own computer (`localhost`), so nobody else on your network can use it.
- To free disk space later: `ollama rm qwen2.5:0.5b`.
- Small models make mistakes and sometimes make things up. That is expected, and it is why Citebook shows its sources and why we test the answers (Steps 6 and 8).
