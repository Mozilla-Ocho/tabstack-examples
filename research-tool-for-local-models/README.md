# Web research tool for a local model

Give a model you run on Ollama two web tools it calls on its own: `web_research` for questions that need current information, and `read_url` for a link the user pastes. The model decides when to call each one. The answer comes back with the sources the tools returned, so citations survive even when a small model drops them.

The folder also has a small adapter that answers Open WebUI's "External" web search and web loader requests with Tabstack, and a latency benchmark next to a local SearXNG.

## Tabstack calls

| Tool | Call | Returns to the model |
|---|---|---|
| `web_research(question)` | `client.agent.research({ query, mode: "fast" })` | The report and its numbered cited pages |
| `read_url(url)` | `client.extract.markdown({ url, metadata: true })` | The page as markdown, trimmed to 8,000 characters for an 8B model |

Code: [src/tabstack.ts](src/tabstack.ts) (the two calls), [src/agent.ts](src/agent.ts) (the Ollama tool-calling loop), [src/openwebui-adapter.ts](src/openwebui-adapter.ts) (the adapter).

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`
- [Ollama](https://ollama.com) installed. `npm start` starts it if it is not running and pulls `qwen3:8b` (about 5 GB) if it is missing. Set `OLLAMA_MODEL` to use another model with tool calling.
- Docker, only for `npm run bench` (it runs SearXNG in a container)

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start
```

`npm start` runs four scripted chat turns with pass or fail checks, then sends Open WebUI's exact request bodies to the adapter and checks the shapes it returns. Results land in `results/`. One run makes 3 fast research calls and about 4 extract calls: about 790 credits at the [pricing page](https://docs.tabstack.ai/pricing) rates.

Other commands:

```bash
npm run chat      # talk to the model with both tools
npm run adapter   # Open WebUI adapter on :8788 (set ADAPTER_KEY)
npm run bench     # latency of each path next to a local SearXNG (Docker), about 1,600 credits
```

To use the adapter, set ADAPTER_KEY (without it the adapter listens on 127.0.0.1 only), run `npm run adapter`, then in Open WebUI go to Admin Panel > Settings > Web Search and set Web Search Engine to `external` with URL `http://<host>:8788/search`, and Web Loader Engine to `external` with URL `http://<host>:8788/load`, both with your ADAPTER_KEY.

## Expected output

From a live run of `npm start` (trace ids removed; full files in [sample-output/](sample-output)):

```text
=== full-moon PASS ===
you> When is the next full moon?
  [web_research ok 8080 ms] {"question":"When is the next full moon?"} actions=1 sources=6
assistant> The next full moon, known as the **Wolf Moon**, will occur on **Friday, January 22, 2027**, at **12:17 PM UTC**. ...

Sources:
[1] Full Moon Calendar 2026 and 2027: Dates, Names and Signs - https://freeastrocartographychart.com/full-moon-calendar
[2] Full moon calendar 2026–2027: every date and UTC time · Skylumi - https://skylumi.org/library/full-moon-calendar
...
  timing: total 15871 ms = model 7791 ms + tools 8080 ms

=== pasted-link PASS ===
you> What does this page say the default request timeout is? https://docs.searxng.org/admin/settings/settings_outgoing.html
  [read_url ok 480 ms] {"url":"https://docs.searxng.org/admin/settings/settings_outgoing.html"} cache=fetch-hit chars=3516
assistant> The default request timeout is **2.0 seconds**, as specified in the `request_timeout` parameter ...

=== no-web-needed PASS ===
you> What is 17 times 23?
assistant> 17 times 23 is 391. ...
  timing: total 594 ms = model 594 ms + tools 0 ms

demo: 4/4 cases pass. Written to results/demo.json
...
checks: {"searchIsList":true,"searchHasResults":true,"searchRespectsCount":true,"searchShape":true,"loadIsList":true,"loadShape":true,"loadSkipsFailures":true,"rejectsWrongKey":true}
adapter: PASS. Written to results/adapter.json
```

`npm run bench`, 5 questions and 5 pasted links, one round ([sample-output/bench-summary.json](sample-output/bench-summary.json)):

| Path | What the model gets | p50 | p90 | Credits per call |
|---|---|---|---|---|
| SearXNG, links only | 20 or more links and snippets | 0.41 s | 0.82 s | 0 |
| SearXNG, then a raw fetch of the top 3 | links plus 3 HTML pages | 1.80 s | 2.39 s | 0 |
| SearXNG, then `/extract/markdown` of the top 3 | links plus 3 markdown pages | 0.95 s | 1.43 s | 30 |
| `/research` fast | a cited answer | 5.87 s | 9.81 s | 250 |
| `/extract/markdown`, pasted link, first call | one page | 0.28 s | 0.58 s | 10 |
| `/extract/markdown`, same link again (cache hit) | one page | 0.13 s | 0.36 s | 10 |

## What this does and does not cover

- It covers a local model choosing between a research call and a page read on its own, with sources attached to every answer, and an adapter for Open WebUI's fixed external search and loader shapes.
- `/research` returns a cited answer, not a list of links. The adapter builds Open WebUI's `[{link, title, snippet}]` list from the cited pages, so a search returns 2 to 5 links and costs 250 credits. If you want SearXNG's links, keep SearXNG for search and use only the `/load` half of the adapter.
- `/research` fast takes several seconds per call (p50 about 6 s above). Balanced mode takes minutes and does not fit an in-chat tool.
- The API is stateless. Conversation context lives in the message history this harness keeps.
- A hosted API cannot serve an air-gapped install.

## Docs

- [Ground your model](https://docs.tabstack.ai/getting-started/ground-your-model)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Markdown extraction](https://docs.tabstack.ai/guides/how-to-use-markdown-endpoint)
- [Search vs research](https://docs.tabstack.ai/guides/search-vs-research)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
