# Testing answers that are never the same twice

A normal test says: _give this input, expect exactly this output._ A language model does not
work like that. Ask the same question twice and the words can differ. So how do you know the app
still works after a change?

## An analogy: marking an exam

You cannot mark an essay by checking it matches the teacher's copy word for word. Instead a
teacher has a **marking scheme**: _Does it mention the key fact? Does it give a source? Does it
avoid making things up?_ Different words, same marks.

Citebook tests work the same way.

## Two kinds of tests

**1. Normal tests (`npm test`, run on every push).** They use a **pretend model** that answers in a
fixed way. That proves our own code is right: the loop, the checks, the numbering of sources,
the error messages. They never need Ollama and never change between runs.

**2. Evals (`npm run eval`, run by you).** They ask the **real model** a fixed set of questions
and mark the answers with a scheme. This measures how good the model is, so the result is a
percentage, not a pass or fail.

## The question set

`server/src/evals/cases.ts` has three small made-up documents (Pets, Garden, Bakery) and questions
with a known answer:

| Question                        | Right document | The answer must contain |
| ------------------------------- | -------------- | ----------------------- |
| How much sun do tomatoes need?  | Garden         | "six hours"             |
| How hot should the oven be?     | Bakery         | "220"                   |
| How far is the moon from Earth? | _none_         | "I could not find that" |

The documents are made up on purpose, so a model cannot answer from its own memory. If it gets
"six hours" right, it read the passage.

## What is marked

**Search:** is the right passage among the closest four, and above the closeness cut-off? For
unanswerable questions: is nothing close enough?

**Answers** are marked twice, because a small model can know the fact and still forget to cite:

- _Right fact:_ the reply is not a refusal and contains the key phrase. For a question with no
  answer, the reply must say it could not find it.
- _Cites a real source:_ it cites at least one source, every `[n]` points at a real source, and a
  cited passage really contains the phrase (not made up, then decorated with a citation). This is
  only marked when the fact was right.

**Tools:** did the model ask for the right tool (`search_documents`, `list_documents`), or none for
"hi"?

## Running it

```
npm run eval              # search only, needs just the embedding model (fast)
npm run eval -- --models  # also answers and tools, asks the chat model (slower)
```

You get a line per section, and for every failure the reason:

```
Search finds the right passage: 12/12 passed (100%)
Answers contain the right fact: 10/12 passed (83%)
Answers cite a real source (when the fact is right): 3/9 passed (33%)
  FAIL "How hot should the oven be?"
       - it cites no source
The model picks the right tool: 2/7 passed (29%)
```

(That is an example of the shape. Run it to get your own numbers.)

## Using it: change one thing, measure again

The first real run of Step 8 (`qwen2.5:0.5b`) showed search at 12/12, but answers at 3/12 in one
lumped score. Splitting it showed the real story: the model got most facts right and simply did
not write `[1]`. That pointed at a fix: add one worked example to the instructions. Run the eval
before and after a change like that, and keep the change only if the number goes up. That is the
whole point of an eval: you stop guessing.

## How the tests test the evals

An eval is code too, and it can be wrong. So the normal tests check the marking itself:

- a good pretend model passes every check
- a model that never cites fails the "cites a source" check
- a model that invents `[9]` fails the "real source" check
- a model that never uses tools scores only on the questions that need none

If the marking could not tell a good model from a bad one, the scores would mean nothing.

## Honest limits

- Twelve questions is a tiny sample. A score of 75% could be 60% or 90% on other questions.
- Model answers vary a little between runs, so a single run is a snapshot.
- "Contains the phrase and cites a passage that holds it" is a sensible check, not a proof that the
  answer is right. A model could write the phrase in a wrong sentence.
- The pretend embedding model in the normal tests ignores little words like "the", because a real
  model is not fooled by them. It matches words, not meaning, so only the real eval tells you how
  well search works.
