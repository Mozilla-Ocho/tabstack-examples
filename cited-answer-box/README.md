# Cited answer box for a web page

A search box on a web page that answers a question with a short report and numbered citations that link to their sources. A small Node server calls `/research`, relays its progress events to the browser over server-sent events, and sends the finished answer. The page turns each `[n]` marker into a link and lists the sources under the answer. Built for product teams adding an "ask" box to a site, app or internal tool.

No framework and no build step: one server file, one function that calls Tabstack, one HTML page.

Docs page: [Add cited answers above your search results](https://docs.tabstack.ai/use-cases/answer-box)

## When to use this

Tabstack's `/research` plans queries, searches, reads pages and writes a report with `[n]` citation markers, all in one call, and streams progress events while it works. This example shows those events in the UI so the reader sees progress during the 6 to 11 seconds a fast answer takes.

The report arrives in one piece at the end: the writing phase sends no partial text, so show a progress state instead of streaming tokens. `/research` answers from the open web. To answer only from your own site, read your pages with `/extract/markdown` and answer with your own model. The server has no rate limit, cache or auth, and every question spends credits, so add those before you expose it.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/cited-answer-box
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start          # then open http://localhost:3006
```

Set `PORT` to change the port. To read the relay without a browser, in a second terminal:

```bash
curl -N "http://localhost:3006/api/ask?q=How%20do%20I%20create%20a%20Python%20virtual%20environment%20with%20uv%3F"
```

To check it end to end with 5 questions (1,250 credits):

```bash
npm run bench      # starts its own server on :3106, writes results/bench.md and results/bench.json
```

## Expected output

The `curl` command above, from a live run (progress events trimmed with `...`, answer cut):

```text
event: trace
data: {"traceId":"a35c3502a5cb5be2e06feaf7c7fcf004","t":240}

event: progress
data: {"event":"planning:end","message":"Planning complete: 6 queries","t":1081}
...
event: progress
data: {"event":"searching:end","message":"Found 4 URLs","t":1629}
...
event: progress
data: {"event":"writing:start","message":"Writing report","t":1629}

event: progress
data: {"event":"writing:end","message":"Report draft complete","t":8071}

event: answer
data: {"query":"How do I create a Python virtual environment with uv?","traceId":"a35c3502a5cb5be2e06feaf7c7fcf004","timing":{"openMs":240,"firstEventMs":240,...,"answerMs":8074},"report":"To create a Python virtual environment using `uv`, ... [1] ..."
```

The server logs one line per question:

```text
answer box on http://localhost:3006
2026-12-29T21:20:47.202Z ok 8074ms 4 cited trace=a35c3502a5cb5be2e06feaf7c7fcf004 q="How do I create a Python virtual environment with uv?"
```

`npm run bench`, from an earlier live run ([sample-output/bench.md](sample-output/bench.md), trace ids removed):

| # | Kind | Question | First event (s) | Answer (s) | Cited pages | Unresolved markers |
|---|---|---|---|---|---|---|
| 1 | news | What was agreed at the COP31 climate summit? | 0.3 | 9.6 | 6 | 0 |
| 2 | news | 삼성전자의 최근 분기 실적 발표 내용은 무엇인가요? 한국어로 답해 주세요. | 0.2 | 10.5 | 4 | 0 |
| 3 | how-to | How do I create a Python virtual environment with uv? | 0.2 | 6.5 | 6 | 0 |
| 4 | comparison | Kindle Paperwhite or Kobo Clara BW: which is better for borrowing library e-books? | 0.2 | 7.0 | 7 | 0 |
| 5 | local | What are the Musée d'Orsay opening hours and ticket prices? | 0.2 | 7.5 | 2 | 0 |

```text
Completed 5/5. Median first event 0.2 s, median answer 7.5 s (min 6.5, max 10.5). Median cited pages 6. Actions billed 5.
```

Answers follow the language of the question when asked, as the Korean question shows.

## Python

`python/server.py` is the server from the docs page in Python, built on the standard library's HTTP server. It serves the docs page's own `python/public/index.html`, a simpler page than the example's `public/index.html`, and needs no `npm install`. The code is explained on [Add cited answers above your search results](https://docs.tabstack.ai/use-cases/answer-box).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/cited-answer-box
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/server.py   # then open http://localhost:3006
```

One question cost 250 credits in a live run. The benchmark is TypeScript only.

## Cost per run

| Call | Per question | Credits |
|---|---|---|
| `/research`, fast mode | 1 action in every run above | 250 |

`npm run bench` asks 5 questions: 1,250 credits. At the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

1. The browser opens `GET /api/ask?q=...` as an `EventSource`.
2. The server calls `client.agent.research({ query, mode: "fast" }).withResponse()` and forwards each progress event's `message` (`planning:end`, `searching:end`, `writing:start` and others) as it arrives.
3. On `complete`, it sends one `answer` event with `report`, `metadata.citedPages` and `usage.actions`.
4. The page maps `[n]` in the report to `citedPages[n-1]`. A marker that matches no cited page is shown in red, not linked.
5. The server aborts a stream that sends no event for 90 seconds.

Code: [src/answer.mjs](src/answer.mjs) (the research call, timings, marker resolution), [src/server.mjs](src/server.mjs) (the SSE relay), [public/index.html](public/index.html) (the page), [src/bench.mjs](src/bench.mjs) (the 5-question check).

## Change it for your data

- **Question scope:** add context to the query in `src/answer.mjs`, such as a product name or "answer for developers".
- **Research mode:** `mode: "balanced"` reads more pages and takes minutes, which does not suit a search box.
- **Rendering:** the page renders a small subset of markdown. Use a real markdown renderer and sanitizer in production.
- **Production:** add auth, a rate limit and a cache in front of `/api/ask`.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `TabstackError: The TABSTACK_API_KEY environment variable is missing or empty` on `npm start` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then start again |
| `event: failed` with `"message":"401 Unauthorized - Invalid token\n"`; server log `failed 401 Unauthorized - Invalid token` | The key is wrong or revoked | Copy the key again from the console and restart the server |
| `q must be 1 to 10,000 characters` | The `q` parameter is empty or too long | Send a question of 1 to 10,000 characters |
| `Error: listen EADDRINUSE: address already in use :::3006` | Port 3006 is in use | `PORT=3007 npm start` |

## Docs

- [Add cited answers above your search results](https://docs.tabstack.ai/use-cases/answer-box)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Research streaming](https://docs.tabstack.ai/guides/research-streaming)
- [Streaming patterns](https://docs.tabstack.ai/guides/streaming-patterns)
- [Research modes](https://docs.tabstack.ai/guides/research-modes)
