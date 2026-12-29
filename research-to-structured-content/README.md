# Research to a cited content outline and brief

Two content workflows that return JSON a content pipeline can use, with checks that the facts trace back to their sources. Built for content and documentation teams, and for developers building content tools, who need drafts grounded in pages they can check.

- **Flow A, topic to outline:** research a topic, then turn the cited report into an article outline in a fixed schema. Every key point lists the numbered sources behind it, and each number in a key point (other than single digits and years) is looked up on the page it cites.
- **Flow B, page to brief:** turn one page into a content brief (angle, key points with a supporting quote, article outline, slide plan, FAQ). Every supporting quote is checked word for word against the page.

Docs page: [Write a brief grounded in live sources](https://docs.tabstack.ai/use-cases/grounded-content)

## When to use this

Tabstack's `/research` returns a cited report on a topic, `/generate/json` turns a page plus your instructions into JSON that matches your schema, and `/extract/markdown` returns page text for the checks. The result is an outline or brief where every point carries a source you can open.

`/research` returns markdown, and `/generate/json` takes a URL with no separate text input, so Flow A passes the report inside `instructions` (cut at 20,000 characters). The source check confirms a number appears on the cited page, not that the page supports the whole claim. Read the sources before publishing. Drafting the article, editing and publishing stay with your writers and your stack.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/research-to-structured-content
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start               # Flow A on the default topic and Flow B on 3 pages, in parallel
npm run balanced        # adds Flow A in balanced research mode
```

Output in `out/`: `outline.json`, `brief-<page>.json`, `research-report.json`, `summary.json`, `run-log.json`. The exit code is 1 if the schema, section count, source numbers or quote checks fail. The number lookup is reported in `summary.json` (`numbers_unsupported`) and does not change the exit code.

## Expected output

`npm start`, from a live run (19.2 s):

```text
[B] en-Content_marketing: schema errors 0, verbatim quotes 5/5
[B] react-learn: schema errors 0, verbatim quotes 6/6
[B] developer-Caching: schema errors 0, verbatim quotes 6/6
[A] research done in 10536 ms, 9 cited pages, actions=1
[A] outline: 5 sections, 15 points, schema errors 0, invalid source ids 0
WORKING: all checks passed
```

From `out/summary.json` in that run:

```json
"a": {
  "schema_errors": [],
  "sections": 5,
  "key_points": 15,
  "invalid_source_ids": [],
  "all_sources_cited": true,
  "numeric_claims": 2,
  "numbers_checked": 3,
  "numbers_in_cited_page": 3,
  "numbers_only_in_notes": 0,
  "numbers_unsupported": 0
}
```

A key point from that outline, with its sources resolved to URLs:

```json
{
  "claim": "Google Search Console launched a Generative AI performance report on June 3, 2026 (globally August 31, 2026), showing URL impressions in AI Overviews and AI Mode.",
  "source_ids": [1, 2, 3],
  "sources": [
    "https://fd-x.co.jp/insights/69-aeo-ai-search",
    "https://developers.google.com/search/docs/fundamentals/ai-optimization-guide?v=20261110",
    "https://www.chaitanyakore.in/insights/aeo-success-metrics"
  ]
}
```

A key point from a brief, with its quote checked against the page ([sample-output/brief-react-learn.json](sample-output/brief-react-learn.json)):

```json
{
  "point": "React applications are built using components, which are self-contained parts of the user interface with their own logic and appearance.",
  "supporting_quote": "React apps are made out of components. A component is a piece of the UI (user interface) that has its own logic and appearance."
}
```

## Python

`python/outline.py` is the research-to-outline script from the docs page in Python: it researches a topic, turns the report into outline JSON with `generate.json`, and checks every number in the outline, except single digits and years, against the page it cites. The code is explained on [Write a brief grounded in live sources](https://docs.tabstack.ai/use-cases/grounded-content).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/research-to-structured-content
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/outline.py               # or: python python/outline.py "your topic"
```

A live run cost 360 credits. The page-to-brief flow is TypeScript only.

## Cost per run

| Call | Count in the live run | Credits |
|---|---|---|
| `/research`, fast mode | 1 action | 250 |
| `/generate/json` (1 outline, 3 briefs) | 4 | 400 |
| `/extract/markdown` (3 quote checks, 5 number checks) | 8 | 80 |
| **Total** | | **730** |

The number checks read each page a numeric key point cites, so the count of `/extract/markdown` calls varies by run (an earlier run made 5). `npm run balanced` adds one balanced research call at 350 per action, plus its outline and checks. At the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

Flow A:

1. `client.agent.research({ query, mode: "fast" })` returns `complete.report` and `metadata.citedPages`.
2. `client.generate.json({ url: citedPages[0].url, json_schema, instructions })` writes the outline, with the report and the numbered source list inside `instructions`.
3. `client.extract.markdown({ url })` on each page a numeric key point cites; the script looks for each number on that page.

Flow B:

1. `client.generate.json({ url, json_schema, instructions })` writes the brief from the page.
2. `client.extract.markdown({ url, content: "full" })` on the same page; each supporting quote must appear in it word for word. The check normalizes markdown links, footnote markers and dashes, because `/extract/markdown` can write an em dash as `--`.

Code: [src/flow-a.ts](src/flow-a.ts), [src/flow-b.ts](src/flow-b.ts), [src/schemas.ts](src/schemas.ts) (outline and brief schemas), [src/lib.ts](src/lib.ts) (calls, schema validation, normalization), [src/run.ts](src/run.ts).

## Change it for your data

| Variable | Default | What it sets |
|---|---|---|
| `TOPIC` | A question about answer engine optimization | The Flow A research topic |
| `URLS` | Wikipedia "Content marketing", MDN "HTTP caching", react.dev "Learn" | Comma-separated pages for Flow B |

```bash
TOPIC="How are teams evaluating local LLMs for code review?" URLS=https://example.com/a,https://example.com/b npm start
```

Edit the outline and brief shapes in `src/schemas.ts`, and the instructions in `src/flow-a.ts` and `src/flow-b.ts`.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `TabstackError: The TABSTACK_API_KEY environment variable is missing or empty` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `"errors": ["A: 401 Unauthorized - Invalid token\n", ...]` in the summary | The key is wrong or revoked | Copy the key again from the console |
| `research returned no cited pages` | The research call finished without cited pages | Rerun; Flow A needs a cited page as its `/generate/json` URL |
| `verbatim quotes N/M` with N below M | A quote in the brief does not appear word for word on the page | Read the quote in `out/brief-<page>.json`; the exit code is 1 |
| `numbers_unsupported` above 0 in `summary.json` | A number in a key point was not found on the page it cites | Check that point against its sources before publishing |

## Docs

- [Write a brief grounded in live sources](https://docs.tabstack.ai/use-cases/grounded-content)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Research to JSON](https://docs.tabstack.ai/guides/research-to-json)
- [Generate JSON](https://docs.tabstack.ai/guides/generate-json)
- [Schema design](https://docs.tabstack.ai/guides/schema-design)
- [Extract markdown](https://docs.tabstack.ai/guides/extract-markdown)
