# Docs lookup tools for a coding agent

Two function tools that let a coding agent check current library and API documentation before it writes code, instead of relying on training data that may be out of date. Built for teams building coding agents, IDE assistants or code review bots.

- `docs_lookup(question, library?)` asks `/research` and returns a short cited answer. For yes or no questions ("is X deprecated?") the answer starts with a verdict line.
- `fetch_docs_page(url)` reads one docs page as markdown.

The tool definitions are plain JSON Schema, the shape OpenAI-style, Ollama and Anthropic-style tool loops accept. The folder includes a one-shot lookup command, a small agent loop on a local model, and benchmarks for both tools.

Docs page: [Give a coding agent a docs lookup tool](https://docs.tabstack.ai/use-cases/agent-docs-lookup)

## When to use this

Tabstack's `/research` searches, reads and answers with numbered sources in one call, in about 8 seconds, which fits a coding agent's turn. `/extract/markdown` returns a docs page as markdown for 10 credits, with a repeat read served from cache in about 0.13 seconds.

The model still decides whether to call a tool and how to use the answer, so check the verdict in your harness when the decision matters (see the agent run below). `docs_lookup` searches the open web, so sources can include tutorials and Q&A sites next to official docs. About 8 seconds per lookup is too slow for autocomplete. Private repos, internal docs and package registries behind a login are out of reach; index those yourself.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))
- For `npm start` only: [Ollama](https://ollama.com) running with `qwen3:8b` pulled (`ollama pull qwen3:8b`), or set `AGENT_MODEL` to another model with tool calling

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/coding-agent-docs-lookup
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm run lookup -- "Is datetime.datetime.utcnow() deprecated?"   # one lookup, no local model
npm start                                                         # agent loop on Ollama, 3 tasks
```

Benchmarks (results land in `runs/`):

```bash
npm run bench           # 20 docs questions through docs_lookup, 5,000 credits
npm run bench:extract   # 19 docs pages through fetch_docs_page, cold then warm, about 380 credits
npm run all             # bench, bench:extract, then the agent loop
```

## Expected output

`npm run lookup`, from a live run (answer cut with `...`):

```text
VERDICT: yes
`datetime.datetime.utcnow()` is officially deprecated in Python, having been marked as such since version **3.12** [1][2][3][4]. The primary reason for its deprecation is that it returns a **naive** `datetime` object, ...
Sources:
[1] datetime — Basic date and time types — Python 3.15.3 documentation - https://docs.python.org/3/library/datetime.html?highlight=strftime
[2] datetime — Basic date and time types — Python 3.15.2 documentation - https://docs.python.org/3/library/datetime.html?highlight=time
[3] Using Python datetime to Work With Dates and Times – Real Python - https://realpython.com/python-datetime
[4] Python datetime.now(): Get the Current Time, Local or UTC | larely learn - https://learn.larely.com/coding/python-datetime-now-current-time-utc
[5] Deprecations — Python 3.15.1 documentation - https://docs.python.org/deprecations
verdict: yes  first event 0.3s  complete 8.5s  actions 1
```

`npm start` on `qwen3:8b`, from the same live session (answers cut):

```text
TASK: Write a Python 3.12 function that returns the current UTC time as a timezone-aware datetime. Make sure you do not use anything deprecated.
Model: qwen3:8b. Tools: 0 (recovered from text: 0), tool time 0.0s, model time 30.2s, total 30.2s

  tool docs_lookup({"library":"Node.js","question":"Is fs.existsSync deprecated in Node.js and what is the recommended alternative?"}) 9.1s
TASK: A teammate left this review comment on my Node.js PR: "fs.existsSync is deprecated, replace it with fs.promises.access". Should I change my code? Answer yes or no and why.
Model: qwen3:8b. Tools: 1 (recovered from text: 0), tool time 9.1s, model time 26.8s, total 35.9s
Yes, you should update your code. While `fs.existsSync` is not yet officially deprecated, ...

  tool docs_lookup({"library":"Next.js","question":"What is the current API for reading cookies in a Next.js App Router server component?"}) 6.1s
TASK: Show me how to read cookies in a Next.js App Router server component with the current API.
Model: qwen3:8b. Tools: 1 (recovered from text: 0), tool time 6.1s, model time 48.5s, total 54.6s
```

In this run the model answered the first task without a tool call, and on the second task it opened with "Yes" while saying the function is not deprecated. An earlier run of the same task answered "No" ([sample-output/agent-transcript.json](sample-output/agent-transcript.json)). Put the verdict in front of the model plainly, or check it in your harness.

`npm run bench`, from an earlier live run ([sample-output/docs-lookup-bench.json](sample-output/docs-lookup-bench.json)):

| Result | Value |
|---|---|
| Calls completed | 20 of 20 |
| Time to answer, p50 / p90 | 7.5 s / 11.1 s |
| Expected verdicts matched | 14 of 14 |
| Answers citing an official docs domain | 18 of 20 |
| Credits | 5,000 |

`npm run bench:extract` ([sample-output/fetch-docs-page-bench.json](sample-output/fetch-docs-page-bench.json)): 19 of 19 pages read, p50 0.9 s on the first read and 0.13 s on a repeat read; 2 pages needed the retry at `effort: "max"`.

## Python

`python/docs_agent.py` is the agent from the docs page in Python: `docs_lookup` and `fetch_docs_page` tools in a loop on Ollama's native `/api/chat` with `qwen3:8b` thinking on. It is shorter than the TypeScript example and has no benchmark. The code is explained on [Give a coding agent a docs lookup tool](https://docs.tabstack.ai/use-cases/agent-docs-lookup).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/coding-agent-docs-lookup
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/docs_agent.py 'A teammate left this review comment on my Node.js PR: "fs.existsSync is deprecated, replace it with fs.promises.access". Should I change my code? Answer yes or no and why.'
```

It needs Ollama running with `qwen3:8b` pulled (`ollama pull qwen3:8b`). In live runs a lookup cost 250 credits and a page read 10, or 20 when a nesting-depth error is retried at `effort: "max"`.

## Cost per run

| Command | Calls | Credits |
|---|---|---|
| `npm run lookup` | 1 fast `/research` action | 250 |
| `npm start` (the live run above) | 2 `docs_lookup` calls | 500 |
| `npm run bench` | 20 fast `/research` actions | 5,000 |
| `npm run bench:extract` | 38 `/extract/markdown` reads (19 pages, cold and warm), plus one call per `effort: "max"` retry (2 in the live run) | 380 as the script counts the reads; each retry is 10 more |

A `fetch_docs_page` call is 10 credits. At the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

1. **`docs_lookup`** calls `client.agent.research({ query, mode: "fast" })` and returns the answer, its numbered sources with domains, and a parsed verdict when the question is yes or no.
2. **`fetch_docs_page`** calls `client.extract.markdown({ url })` and returns the page cut at 12,000 characters (24,000 in the benchmark) with a `truncated` flag. On a nesting-depth error it retries once with `effort: "max"`.
3. **The agent loop** sends both tool definitions to Ollama's `/api/chat`, runs any tool call the model makes, and returns the result to the model until it answers.

Code: [src/tools.ts](src/tools.ts) (definitions and both calls), [src/agent.ts](src/agent.ts) (the Ollama loop), [src/lookup.ts](src/lookup.ts) (one lookup), [src/bench-research.ts](src/bench-research.ts) and [src/bench-extract.ts](src/bench-extract.ts) (benchmarks), [src/queries.ts](src/queries.ts) (the 20 benchmark questions with expected verdicts).

## Change it for your data

- **Your agent:** copy the two definitions and handlers from `src/tools.ts` into your tool loop. They take and return plain JSON.
- **Model:** `AGENT_MODEL` (default `qwen3:8b`) and `OLLAMA_URL` (default `http://localhost:11434`).
- **Tasks:** edit the task list in `src/agent.ts`; benchmark questions and expected verdicts live in `src/queries.ts`.
- **Page size:** change the character cap in `src/tools.ts` to fit your model's context.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `TabstackError: The TABSTACK_API_KEY environment variable is missing or empty` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `docs_lookup failed: Error: 401 Unauthorized - Invalid token` | The key is wrong or revoked | Copy the key again from the console |
| `Set TABSTACK_API_KEY in the environment first.` | `npm run all` without a key | Export the key first |
| `Ollama is not reachable at http://localhost:11434; skipping the agent loop.` | Ollama is not running | Start it with `ollama serve`, or set `OLLAMA_URL` |
| `Ollama is up but qwen3:8b is not pulled; skipping the agent loop (ollama pull qwen3:8b).` | The model is missing | `ollama pull qwen3:8b`, or set `AGENT_MODEL` |
| `usage: npm run lookup -- "your question"` | `npm run lookup` with no question | Put the question after `--` |

## Docs

- [Give a coding agent a docs lookup tool](https://docs.tabstack.ai/use-cases/agent-docs-lookup)
- [Tool calling](https://docs.tabstack.ai/guides/tool-calling)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Extract markdown](https://docs.tabstack.ai/guides/extract-markdown)
- [Effort levels](https://docs.tabstack.ai/guides/effort-levels)
- [Set up a coding agent](https://docs.tabstack.ai/getting-started/coding-agents)
