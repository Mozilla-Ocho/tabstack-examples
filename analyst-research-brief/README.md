# Analyst research brief with checked figures

Send one analyst question to `/research`, then check its numbers. The script reads the pages the report cites and the company's own earnings release with `/extract/json`, pulls market size claims and quarterly financials out as numbers, and marks each figure in the report as a match or a mismatch with its source. The output is a markdown brief an analyst can take into a meeting, with every figure linked to the page it came from.

The default question covers the surgical robotics market and Intuitive Surgical (NASDAQ: ISRG).

## Tabstack calls

| Step | Call | What it returns |
|---|---|---|
| Research | `client.agent.research({ query, mode, nocache: true }).withResponse()` in each requested mode | The report, `citedPages`, event counts and `usage.actions` |
| Release list | `client.extract.markdown({ url, content: "full", nocache: true })` and `client.extract.json` on the investor relations home page | The links on the page and the list of news releases. A release link from `/extract/json` is used only if the same link appears in the page markdown. |
| Financials | `client.extract.json({ url, json_schema, nocache: true }).withResponse()` on the latest earnings release | Revenue, net income, EPS, procedure growth, systems placed, installed base, guidance, as numbers |
| Market figures | `client.extract.json` on up to 8 cited pages, 90 seconds each | Every market size figure on the page, with year, value, CAGR, publisher and scope |

Every `/extract/json` call keeps the `X-Tabstack-*` provenance headers, so each figure in the brief carries its URL, origin status and retrieved-at time.

Code: [src/run.ts](src/run.ts) (the calls), [src/config.ts](src/config.ts) (the question and schemas), [src/brief.ts](src/brief.ts) (matching and the brief), [src/render.ts](src/render.ts) (re-render a saved run without new calls).

## Prerequisites

- Node.js 20.11 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start                          # fast mode, about 20 to 35 s
MODES=fast,balanced npm start      # both modes on the same question, about 4 min
npm run render -- runs/<stamp>     # rebuild a brief from a saved run
```

Options (environment): `QUESTION`, `COMPANY_IR_HOME`, `MODES`, `MAX_MARKET_PAGES` (default 8), `MARKET_PAGE_TIMEOUT_MS` (default 90000). The market and financials schemas in `src/config.ts` are written for this question; change them with it.

A fast run is one research action at 250 credits plus up to 10 `/extract/json` calls at 50 and one `/extract/markdown` at 10. Balanced mode bills 350 per action and used 3 actions in the run below. Rates are from the [pricing page](https://docs.tabstack.ai/pricing). Output: `runs/<stamp>/brief.md` plus the raw JSON. The exit code is 2 if any of the 6 checks fails.

## Expected output

`npm start`, from a live run:

```text
[20:48:53] wrote runs/2026-12-29T20-48-35/brief.md in 18.4 s total
[20:48:53] checks: PASS every requested research mode completed | PASS 3+ market size claims with value, year and URL | PASS 3+ competitors traceable to a cited page | PASS revenue plus 3+ more figures with URL, retrieved-at and origin status | PASS every extracted figure compared with each report | PASS extracted revenue matches at least one research report
```

The financials section of that brief ([sample-output/brief-fast.md](sample-output/brief-fast.md)):

| Metric | Extracted value | fast report |
|---|---|---|
| Revenue (USD m) | 3050 | match |
| GAAP net income (USD m) | 523 | match |
| GAAP diluted EPS (USD) | 1.49 | match |
| Worldwide procedure growth (%) | 14 | match |
| da Vinci systems placed | 546 | match |
| Installed base (systems) | 12094 | match |
| FY procedure growth guidance | 14% to 15% | match |

With `MODES=fast,balanced` ([sample-output/brief-fast-and-balanced.md](sample-output/brief-fast-and-balanced.md)):

| Mode | Wall time (s) | Billed actions | Credits | Cited pages | Pages analyzed | Report words |
|---|---|---|---|---|---|---|
| fast | 12.5 | 1 | 250 | 8 | 8 | 247 |
| balanced | 204.8 | 3 | 1050 | 22 | 44 | 978 |

In that run the fast report left out GAAP net income and GAAP diluted EPS and stated only non-GAAP EPS; the balanced report matched on every figure it stated.

## What this does and does not cover

- It covers a cited research answer with its figures checked against the pages behind them, and the company's numbers read from its own release.
- The report is markdown. Figures come out of `/research` as text; the numbers checked here come from `/extract/json` on the cited pages.
- Fast and balanced reports on the same question can state different figures. Check before quoting, which is what the match column is for.
- A fast report can occasionally come back with no cited pages and citation markers that match nothing. The script treats that as a failed run and retries once (`RESEARCH_RETRIES`).
- Some cited pages state no figures, time out, or are aggregator pages. The brief lists each page read and what it returned.
- `/extract/json` can return a link that is not on the page. The script checks release links against the page markdown and rejects those that do not appear there.
- Paid research databases, filings behind a login and analyst models are out of reach.

## Docs

- [Research guide](https://docs.tabstack.ai/guides/research)
- [Effort levels and research modes](https://docs.tabstack.ai/guides/effort-levels)
- [Extract JSON](https://docs.tabstack.ai/guides/how-to-extract-json)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Claim verification example](https://docs.tabstack.ai/examples/claim-verification)
