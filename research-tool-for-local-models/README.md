# Web research tool for a local model

Give a model you run on Ollama two web tools it calls on its own: `web_research` for questions that need current information, and `read_url` for a link the user pastes. The answer comes back with the sources the tools returned, so citations survive even when the model drops them. Built for developers who run their own models and want them grounded in live sources without building a search and fetch stack.

The folder also has an adapter that answers Open WebUI's "External" web search and web loader requests with Tabstack, and a latency benchmark next to a local SearXNG.

Docs page: [Ground your own model in live sources](https://docs.tabstack.ai/getting-started/ground-your-model)

## When to use this

Tabstack runs the web loop outside your model: `/research` plans the queries, searches, reads the pages and returns a cited answer in one call, and `/extract/markdown` returns a pasted link as clean markdown. Your model only decides which tool to call and writes the reply, which suits an 8B model with a small context.

`/research` returns a cited answer, not a list of links, and fast mode takes several seconds per call (p50 about 6 s in the benchmark below). If you want a raw link list in milliseconds, keep a search engine such as SearXNG for search and use Tabstack for page reads. Balanced mode takes minutes and does not fit an in-chat tool. The API is stateless, so conversation history stays in your harness. A hosted API cannot serve an air-gapped install.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))
- [Ollama](https://ollama.com) installed. `npm start` starts it if it is not running and pulls `qwen3:8b` (about 5 GB) if it is missing. Set `OLLAMA_MODEL` to use another model with tool calling.
- Docker, only for `npm run bench` (it runs SearXNG in a container)

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/research-tool-for-local-models
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start
```

`npm start` runs four scripted chat turns with pass or fail checks, then sends Open WebUI's request bodies to the adapter and checks the shapes it returns. Results land in `results/`.

Other commands:

```bash
npm run chat      # talk to the model with both tools; an empty line quits
npm run adapter   # Open WebUI adapter on :8788
npm run bench     # latency of each path next to a local SearXNG (Docker), about 1,600 credits
```

### Connect Open WebUI

1. Set `ADAPTER_KEY` to a secret of your choice. Without it, the adapter listens on 127.0.0.1 only.
2. Run `npm run adapter`.
3. In Open WebUI, go to **Admin Panel > Settings > Web Search**. Set **Web Search Engine** to `external` with URL `http://<host>:8788/search`, and **Web Loader Engine** to `external` with URL `http://<host>:8788/load`, both with your `ADAPTER_KEY`.

## Expected output

`npm start`, from a live run (answers and trace ids cut with `...`):

```text
== 1/2 local model with web tools ==
=== full-moon PASS ===
you> When is the next full moon?
  [web_research ok 7247 ms] {"question":"When is the next full moon?"} actions=1 sources=1 ...
assistant> The next full moon, known as the **Wolf Moon**, will occur on **Friday, January 22, 2027**, at **12:17 PM UTC**. It will also be a **Supermoon**.
Sources:
[1] Full Moon Calendar 2026 and 2027: Dates, Names and Signs - https://freeastrocartographychart.com/full-moon-calendar
  timing: total 39856 ms = model 32608 ms + tools 7247 ms
  checks: {"calledExpectedTool":true,"toolSucceeded":true,"answerCitesSource":true}
=== ollama-release PASS ===
...
=== pasted-link PASS ===
you> What does this page say the default request timeout is? https://docs.searxng.org/admin/settings/settings_outgoing.html
  [read_url ok 489 ms] {"url":"https://docs.searxng.org/admin/settings/settings_outgoing.html"} cache=hit chars=3516 ...
assistant> The default request timeout is **2.0 seconds**, as specified in the `request_timeout` parameter ...
=== no-web-needed PASS ===
you> What is 17 times 23?
assistant> 17 times 23 is 391. This is a mathematical calculation that does not require external information.
  timing: total 13467 ms = model 13467 ms + tools 0 ms
  checks: {"noToolCalled":true}
demo: 4/4 cases pass. Written to results/demo.json
== 2/2 Open WebUI adapter ==
...
checks: {"searchIsList":true,"searchHasResults":true,"searchRespectsCount":true,"searchShape":true,"loadIsList":true,"loadShape":true,"loadSkipsFailures":true,"rejectsWrongKey":true}
adapter: PASS. Written to results/adapter.json
```

Model time depends on your hardware; the tool times are Tabstack's. Full files from an earlier run: [sample-output/](sample-output).

`npm run bench`, 5 questions and 5 pasted links, one round, from an earlier live run ([sample-output/bench-summary.json](sample-output/bench-summary.json)):

| Path | What the model gets | p50 | p90 | Credits per call |
|---|---|---|---|---|
| SearXNG, links only | 20 or more links and snippets | 0.41 s | 0.82 s | 0 |
| SearXNG, then a raw fetch of the top 3 | links plus 3 HTML pages | 1.80 s | 2.39 s | 0 |
| SearXNG, then `/extract/markdown` of the top 3 | links plus 3 markdown pages | 0.95 s | 1.43 s | 30 |
| `/research` fast | a cited answer | 5.87 s | 9.81 s | 250 |
| `/extract/markdown`, pasted link, first call | one page | 0.28 s | 0.58 s | 10 |
| `/extract/markdown`, same link again (cache hit) | one page | 0.13 s | 0.36 s | 10 |

## Python

`python/` holds the three files from the docs pages in Python. They are shorter than the TypeScript example: no scripted checks and no benchmark.

- `ground.py`: `web_research` and `read_url` tools in a loop on Ollama's native `/api/chat`. Explained on [Give a model you run web search and read tools](https://docs.tabstack.ai/getting-started/ground-your-model).
- `web_tools_openai.py`: the same tools on an OpenAI-compatible `/chat/completions` endpoint, Ollama's `/v1` by default (`OPENAI_BASE_URL`, `MODEL`). Explained on [Give a model web tools](https://docs.tabstack.ai/guides/tool-calling).
- `openwebui_adapter.py`: Open WebUI's External web search and web loader, on the standard library's HTTP server. It refuses to start without `ADAPTER_KEY`. Explained on [Open WebUI](https://docs.tabstack.ai/integrations/open-webui).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/research-tool-for-local-models
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/ground.py "What is the latest Node.js LTS release?"
python python/web_tools_openai.py "Summarize https://example.com in one sentence."
ADAPTER_KEY=choose-a-long-random-string python python/openwebui_adapter.py   # listening on port 8788
```

`ground.py` and `web_tools_openai.py` need Ollama running with `qwen3:8b` pulled (`ollama pull qwen3:8b`); set `OLLAMA_MODEL` or `MODEL` for another model with tool calling. In live runs a research turn cost 250 credits, a link 10, and a question with no tool call nothing.

## Cost per run

| Command | Calls | Credits |
|---|---|---|
| `npm start` | 3 fast `/research` actions, about 4 `/extract/markdown` | about 790 |
| `npm run chat` | 250 per `web_research` call, 10 per `read_url` call | depends on the chat |
| `npm run adapter` | 250 per search request, 10 per loaded URL | depends on use |
| `npm run bench` | 5 fast research actions and 35 `/extract/markdown` calls per round, plus SearXNG | 1,600 |

At the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

1. The harness sends the conversation and two tool definitions to Ollama's `/api/chat`.
2. When the model calls `web_research(question)`, the harness calls `client.agent.research({ query, mode: "fast" })` and returns the report with its numbered cited pages.
3. When the model calls `read_url(url)`, the harness calls `client.extract.markdown({ url, metadata: true })` and returns the page trimmed to 8,000 characters for an 8B model. A page that was cut says so in the printed source list, and a page with no text is reported to the model as not read.
4. The model writes the reply; the harness appends the sources the tools returned.
5. The adapter maps Open WebUI's `/search` request to `/research` (building the `[{link, title, snippet}]` list from the cited pages) and `/load` to `/extract/markdown`.

Code: [src/tabstack.ts](src/tabstack.ts) (the two calls), [src/agent.ts](src/agent.ts) (the Ollama tool-calling loop), [src/openwebui-adapter.ts](src/openwebui-adapter.ts) (the adapter).

## Change it for your data

| Variable | Default | What it sets |
|---|---|---|
| `OLLAMA_MODEL` | `qwen3:8b` | The local model (needs tool calling) |
| `OLLAMA_URL` | `http://localhost:11434` | The Ollama server |
| `ADAPTER_PORT` | `8788` | The adapter's port |
| `ADAPTER_KEY` | unset | The key Open WebUI sends; without it the adapter listens on 127.0.0.1 only |
| `SEARXNG_URL` | `http://localhost:18080` | The SearXNG instance for the benchmark |
| `BENCH_ROUNDS` | `1` | Benchmark rounds |

To use the tools in your own harness, copy the two calls from `src/tabstack.ts` and the tool definitions from `src/agent.ts`.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `Set TABSTACK_API_KEY first.` (after a `TABSTACK_API_KEY:` prefix from `npm start` or `npm run bench`) | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `401 Unauthorized - Invalid token` | The key is wrong or revoked | Copy the key again from the console |
| `error: Ollama returned 404: {"error":"model 'name' not found"}` in `npm run chat` | The model in `OLLAMA_MODEL` is not pulled | `ollama pull <model>`; `npm start` pulls it for you |
| A case shows `FAIL` with `"calledExpectedTool":false` | The model answered without calling the tool the case expects | Try another model with tool calling, or run again; the model's tool choice varies between runs |
| Open WebUI shows no results | The adapter is on 127.0.0.1 or the key does not match | Set `ADAPTER_KEY` and enter the same key in Open WebUI |

## Docs

- [Ground your own model in live sources](https://docs.tabstack.ai/getting-started/ground-your-model)
- [Open WebUI integration](https://docs.tabstack.ai/integrations/open-webui)
- [Tool calling](https://docs.tabstack.ai/guides/tool-calling)
- [Search vs research](https://docs.tabstack.ai/guides/search-vs-research)
- [Extract markdown](https://docs.tabstack.ai/guides/extract-markdown)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
