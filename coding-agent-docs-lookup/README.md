# Docs lookup tools for a coding agent

Two function tools that let a coding agent check current library and API documentation before it writes code, so it does not rely on training data that may be out of date:

- `docs_lookup(question, library?)` asks `/research` and returns a short cited answer. For yes or no questions ("is X deprecated?") the answer starts with a verdict line.
- `fetch_docs_page(url)` reads one docs page as markdown.

The tool definitions are plain JSON Schema, the shape OpenAI-style, Ollama and Anthropic-style tool loops accept. The folder includes a small agent loop on a local model to show them in use, a one-shot lookup command, and benchmarks for both tools.

## Tabstack calls

| Tool | Call | Returns to the model |
|---|---|---|
| `docs_lookup` | `client.agent.research({ query, mode: "fast" })` | The answer, its numbered sources with domains, and a parsed verdict when the question is yes or no |
| `fetch_docs_page` | `client.extract.markdown({ url })`, retried once with `effort: "max"` on a nesting-depth error | The page as markdown, cut at 12,000 characters for the agent (24,000 in the benchmark), with a `truncated` flag |

Code: [src/tools.ts](src/tools.ts) (the definitions and both calls), [src/agent.ts](src/agent.ts) (the Ollama loop), [src/lookup.ts](src/lookup.ts) (one lookup from the command line), [src/bench-research.ts](src/bench-research.ts) and [src/bench-extract.ts](src/bench-extract.ts) (benchmarks), [src/queries.ts](src/queries.ts) (the 20 benchmark questions with expected verdicts).

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`
- For `npm start` only: [Ollama](https://ollama.com) running with `qwen3:8b` pulled (`ollama pull qwen3:8b`), or set `AGENT_MODEL` to another model with tool calling. Without Ollama the agent step prints a message and exits.

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm run lookup -- "Is datetime.datetime.utcnow() deprecated?"   # one lookup, no local model
npm start                                                         # agent loop on Ollama, 3 tasks
```

Other commands:

```bash
npm run bench           # 20 docs questions through docs_lookup, 5,000 credits
npm run bench:extract   # 19 docs pages through fetch_docs_page, cold then warm, about 380 credits
npm run all             # bench, bench:extract, then the agent loop
```

A lookup is one fast research action at 250 credits; a page read is 10 credits. Rates are from the [pricing page](https://docs.tabstack.ai/pricing). Results land in `runs/`.

## Expected output

`npm run lookup`, from a live run:

```text
VERDICT: yes, `datetime.datetime.utcnow()` is deprecated. It was officially deprecated in **Python 3.12** because it returns a "naive" `datetime` object ... use `datetime.datetime.now(tz=datetime.UTC)` [4][2]. ...

Sources:
[1] Using Python datetime to Work With Dates and Times – Real Python - https://realpython.com/python-datetime
[2] datetime — Basic date and time types — Python 3.15.2 documentation - https://docs.python.org/3/library/datetime.html?highlight=time
[3] Dates and Times — The Hitchhiker's Guide to Python - https://docs.python-guide.org/scenarios/datetime
[4] Deprecations — Python 3.15.1 documentation - https://docs.python.org/deprecations

verdict: yes  first event 0.4s  complete 8.6s  actions 1
```

`npm run bench` ([sample-output/docs-lookup-bench.json](sample-output/docs-lookup-bench.json)):

```text
 3 q03-node-existssync            ok  first 0.2s search-done 2.2s complete 7.9s actions 1 sources 3 (official 2) verdict no ✓ patterns ✓
 6 q06-py-distutils               ok  first 0.2s search-done 1.7s complete 11.1s actions 1 sources 8 (official 7) verdict no ✓ patterns ✓
11 q11-go-ioutil                  ok  first 0.2s search-done 1.6s complete 4.0s actions 1 sources 5 (official 5) verdict yes ✓ patterns ✓
```

| Result | Value |
|---|---|
| Calls completed | 20 of 20 |
| Time to answer, p50 / p90 | 7.5 s / 11.1 s |
| Expected verdicts matched | 14 of 14 |
| Answers citing an official docs domain | 18 of 20 |
| Credits | 5,000 |

`npm run bench:extract` ([sample-output/fetch-docs-page-bench.json](sample-output/fetch-docs-page-bench.json)): 19 of 19 pages read, p50 0.9 s on the first read and 0.13 s on a repeat read; 2 pages needed the retry at `effort: "max"`.

The agent loop on `qwen3:8b` ([sample-output/agent-transcript.json](sample-output/agent-transcript.json)):

```text
  tool docs_lookup({"library":"Node.js","question":"Is fs.existsSync deprecated in Node.js and what is the recommended alternative?"}) 7.5s

TASK: A teammate left this review comment on my Node.js PR: "fs.existsSync is deprecated, replace it with fs.promises.access". Should I change my code? Answer yes or no and why.
Model: qwen3:8b. Tools: 1 (recovered from text: 0), tool time 7.5s, model time 17.0s, total 24.4s
No, you should **not** change your code unless you specifically need asynchronous behavior. Here's why:
1. **`fs.existsSync` is not deprecated** in Node.js (confirmed by [Node.js v26.15.1 docs](https://nodejs.org/download/release/latest/docs/api/fs.html)). ...
```

## What this does and does not cover

- It covers tool definitions an agent can call, a verdict line for yes or no questions, and a page reader with a size cap.
- The model decides whether to call a tool and how to use the answer. In the run above, `qwen3:8b` answered the first task without calling any tool. In an earlier run of the same tasks, the tool returned "not deprecated" on the second task and the model still opened with "Yes". Put the verdict in front of the model plainly, or check it in your harness, if the decision matters.
- `docs_lookup` searches the open web, so sources can include tutorials and Q&A sites next to official docs. The benchmark counts how many answers cite an official domain.
- About 7 seconds per lookup fits a coding agent's turn; it is too slow for autocomplete.
- Some docs pages fail at the default effort with a nesting-depth error and succeed at `effort: "max"`; the tool retries once.
- Private repos, internal docs and package registries behind a login are out of reach.

## Docs

- [Documentation lookup example](https://docs.tabstack.ai/examples/documentation-lookup)
- [Ground your model](https://docs.tabstack.ai/getting-started/ground-your-model)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Markdown extraction](https://docs.tabstack.ai/guides/how-to-use-markdown-endpoint)
- [Effort levels](https://docs.tabstack.ai/guides/effort-levels)
