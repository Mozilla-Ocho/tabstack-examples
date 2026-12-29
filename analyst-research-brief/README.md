# Analyst research brief with checked figures

Send one analyst question to `/research`, then check its numbers. The script reads the pages the report cites and the company's own earnings release with `/extract/json`, pulls market size claims and quarterly financials out as numbers, and marks each figure in the report as a match or a mismatch with its source. The output is a markdown brief an analyst can take into a meeting, with every figure linked to the page it came from. Built for investment, strategy and market research teams.

The default question covers the surgical robotics market and Intuitive Surgical (NASDAQ: ISRG).

Docs page: [Build an analyst brief from many sources](https://docs.tabstack.ai/use-cases/analyst-brief)

## When to use this

Tabstack's `/research` returns a cited report from many sources in one call, and `/extract/json` reads a cited page or an earnings release into numbers you can compare. Together they give you a report plus a check of each figure against the page behind it, with `X-Tabstack-*` provenance (URL, origin status, retrieved-at) on every number.

`/research` returns markdown, and fast and balanced reports on the same question can state different figures, or leave some out. Check before quoting, which is what the match column is for. Paid research databases, filings behind a login and analyst models are out of reach; bring those from your own data sources.

## Prerequisites

- Node.js 20.11 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/analyst-research-brief
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start                          # fast mode, about 20 to 35 s
MODES=fast,balanced npm start      # both modes on the same question, about 4 min
npm run render -- runs/<stamp>     # rebuild a brief from a saved run, no API calls
```

Output: `runs/<stamp>/brief.md` plus the raw JSON (`research-<mode>.json`, `figures.json`). The exit code is 2 if any of the 6 checks fails.

## Expected output

`npm start`, from a live run (log lines trimmed with `...`):

```text
[21:20:35] modes: fast (run in parallel on the identical question)
[21:20:40] extract ir-news-list: 4932 ms origin=200 https://isrg.intuitive.com/
[21:20:57] research fast: complete in 22.0 s
[21:20:57] release link rejected: https://isrg.intuitive.com/news-releases/news-release-details/intuitive-announces-third-quarter-earnings (link returned by extract.json is not on the page)
[21:21:02] extract financials: 4463 ms origin=200 https://isrg.intuitive.com/news-releases/news-release-details/intuitive-announces-third-quarter-earnings-6
[21:21:02] extract market: 4524 ms origin=200 https://www.comparemarketresearch.com/markets/surgical-robotics-market
...
[21:21:08] wrote runs/2026-12-29T21-20-35/brief.md in 32.5 s total
[21:21:08] checks: PASS every requested research mode completed | PASS 3+ market size claims with value, year and URL | PASS 3+ competitors traceable to a cited page | PASS revenue plus 3+ more figures with URL, retrieved-at and origin status | PASS every extracted figure compared with each report | PASS extracted revenue matches at least one research report
```

The financials section of that brief:

| Metric | Extracted value | fast report |
|---|---|---|
| Revenue (USD m) | 3050 | match |
| Revenue growth YoY (%) | 22 | match |
| GAAP net income (USD m) | 523 | not stated |
| GAAP diluted EPS (USD) | 1.49 | not stated |
| Non-GAAP diluted EPS (USD) | 3 | match |
| Worldwide procedure growth (%) | 14 | match |
| da Vinci systems placed | 546 | match |
| Installed base (systems) | 12094 | match |
| FY procedure growth guidance | 14% to 15% | not matched (check wording) |

With `MODES=fast,balanced`, from an earlier live run ([sample-output/brief-fast-and-balanced.md](sample-output/brief-fast-and-balanced.md)):

| Mode | Wall time (s) | Billed actions | Credits | Cited pages | Pages analyzed | Report words |
|---|---|---|---|---|---|---|
| fast | 12.5 | 1 | 250 | 8 | 8 | 247 |
| balanced | 204.8 | 3 | 1050 | 22 | 44 | 978 |

In that run the fast report left out GAAP net income and GAAP diluted EPS; the balanced report matched on every figure it stated. A fast-only brief: [sample-output/brief-fast.md](sample-output/brief-fast.md).

## Python

`python/brief.py` is the brief script from the docs page in Python: one cited research call, market figures read from the cited pages and checked against the report, and the latest quarter from the company's own release. The code is explained on [Build an analyst brief from many sources](https://docs.tabstack.ai/use-cases/analyst-brief).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/analyst-research-brief
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/brief.py
```

A live run cost 610 credits. The markdown brief and the fast and balanced comparison are TypeScript only.

## Cost per run

| Call | Count in the live run | Credits |
|---|---|---|
| `/research`, fast mode | 1 action | 250 |
| `/extract/markdown` (investor relations page links) | 1 | 10 |
| `/extract/json` (release list, financials, 6 market pages) | 8 | 400 |
| **Total** | | **660** |

The number of market pages read varies with the pages the report cites, up to `MAX_MARKET_PAGES` (8), so a fast run costs 260 plus 50 per `/extract/json` call, at most 760. Balanced mode bills 350 per action and used 3 actions in the run above. At the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

1. **Research.** `client.agent.research({ query, mode, nocache: true }).withResponse()` in each requested mode returns the report, `citedPages`, event counts and `usage.actions`.
2. **Find the latest release.** `client.extract.markdown({ url, content: "full", nocache: true })` and `client.extract.json` on the investor relations home page return its links and its list of news releases. A release link from `/extract/json` is used only if the same link appears in the page markdown.
3. **Read the financials.** `client.extract.json({ url, json_schema, nocache: true }).withResponse()` on the latest earnings release returns revenue, net income, EPS, procedure growth, systems placed, installed base and guidance as numbers.
4. **Read the market figures.** `client.extract.json` on up to 8 cited pages, 90 seconds each, returns every market size figure on the page with year, value, CAGR, publisher and scope.
5. **Compare.** Each extracted figure is matched against the numbers in each report, and the brief lists each page read and what it returned.

Code: [src/run.ts](src/run.ts) (the calls), [src/config.ts](src/config.ts) (the question and schemas), [src/brief.ts](src/brief.ts) (matching and the brief), [src/render.ts](src/render.ts) (re-render a saved run).

## Change it for your data

| Variable | Default | What it sets |
|---|---|---|
| `QUESTION` | The surgical robotics question | The analyst question |
| `COMPANY_IR_HOME` | `https://isrg.intuitive.com/` | The investor relations home page to read releases from |
| `MODES` | `fast` | `fast`, `balanced`, or both, comma-separated |
| `MAX_MARKET_PAGES` | `8` | Cited pages to read for market figures |
| `MARKET_PAGE_TIMEOUT_MS` | `90000` | Timeout per market page |
| `RESEARCH_RETRIES` | `1` | Retries when a report comes back with no cited pages |

The market and financials schemas in `src/config.ts` are written for this question; change them with it.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `TabstackError: The TABSTACK_API_KEY environment variable is missing or empty` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `research fast: FAILED AuthenticationError 401 401 Unauthorized - Invalid token`, then `No research mode completed; see runs/<stamp>` | The key is wrong or revoked | Copy the key again from the console |
| `release link rejected: <url> (link returned by extract.json is not on the page)` | `/extract/json` returned a link that is not on the page | Expected; the script falls back to links that appear in the page markdown |
| `research fast: retrying (1/1)` | The report came back with no cited pages, or the call failed with an error other than 400 or 403 | Expected once; that mode fails if the retry also fails, and the run exits 1 only when no mode completes |
| `FAIL` in the checks line, exit code 2 | A figure or source the checks expect is missing | Read the brief's page list to see which page returned nothing |

## Docs

- [Build an analyst brief from many sources](https://docs.tabstack.ai/use-cases/analyst-brief)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Research modes](https://docs.tabstack.ai/guides/research-modes)
- [Extract JSON](https://docs.tabstack.ai/guides/extract-json)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Claim verification example](https://docs.tabstack.ai/examples/claim-verification)
