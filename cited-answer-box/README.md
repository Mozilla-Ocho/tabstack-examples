# Cited answer box for a web page

A search box on a web page that answers a question with a short report and numbered citations that link to their sources. A small Node server calls `/research`, relays its progress events to the browser over server-sent events, and sends the finished answer. The page turns each `[n]` marker into a link to the cited page and lists the sources under the answer.

No framework and no build step: one server file, one function that calls Tabstack, one HTML page.

## Tabstack calls

| Call | Returns |
|---|---|
| `client.agent.research({ query, mode: "fast" }).withResponse()` | A stream of progress events (`planning:start`, `searching:end`, `writing:start` and others), then `complete` with `report`, `metadata.citedPages` and `usage.actions` |

The server forwards each progress event's `message` to the browser as it arrives, then sends the answer as one event when `complete` arrives. `[n]` in the report maps to `citedPages[n-1]`. A marker that matches no cited page is shown in red, not linked. The server aborts a stream that sends no event for 90 seconds.

Code: [src/answer.mjs](src/answer.mjs) (the research call, timings, marker resolution), [src/server.mjs](src/server.mjs) (the SSE relay), [public/index.html](public/index.html) (the page), [src/bench.mjs](src/bench.mjs) (5 questions through the running server).

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start          # then open http://localhost:3006
```

Each question is one fast research call: 250 credits per action, usually one action, at the [pricing page](https://docs.tabstack.ai/pricing) rates. Set `PORT` to change the port.

To check it end to end without a browser:

```bash
npm run bench      # starts the server on :3106, asks 5 questions, writes results/bench.md and results/bench.json
```

The relay can also be read with curl:

```bash
curl -N "http://localhost:3006/api/ask?q=How%20do%20I%20create%20a%20Python%20virtual%20environment%20with%20uv%3F"
```

## Expected output

`npm run bench`, from a live run ([sample-output/bench.md](sample-output/bench.md), trace ids removed):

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

The relay as the browser receives it ([sample-output/sse-relay.txt](sample-output/sse-relay.txt)):

```text
event: progress
data: {"event":"planning:end","message":"Planning complete: 6 queries","t":1029}

event: progress
data: {"event":"searching:end","message":"Found 9 URLs","t":1763}

event: progress
data: {"event":"writing:start","message":"Writing report","t":1765}

event: progress
data: {"event":"writing:end","message":"Report draft complete","t":9994}

event: answer
data: {"query":"How do I create a Python virtual environment with uv?", ...}
```

## What this does and does not cover

- It covers a cited answer on a page, with progress shown while research runs, and the marker-to-link rule.
- The report arrives in one piece in the `complete` event. Fast mode took 6 to 11 seconds in the run above, and the writing phase sends no events, so show a progress state instead of streaming text.
- Answers follow the language of the question when asked, as the Korean question above shows.
- The server has no rate limit, cache or auth. Put those in front of it before you expose it, since every question spends credits.
- The page renders a small subset of markdown. Use a real markdown renderer and sanitizer for production.
- `/research` answers from the open web. To answer only from your own site, read your pages with `/extract/markdown` and answer with your own model.

## Docs

- [Research guide](https://docs.tabstack.ai/guides/research)
- [Streaming patterns](https://docs.tabstack.ai/guides/streaming-patterns)
- [Search vs research](https://docs.tabstack.ai/guides/search-vs-research)
- [Effort levels and research modes](https://docs.tabstack.ai/guides/effort-levels)
