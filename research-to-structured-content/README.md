# Research to a cited content outline and brief

Two content workflows that return JSON a content pipeline can use, with checks that the facts trace back to their sources:

- **Flow A, topic to outline:** research a topic, then turn the cited report into an article outline in a fixed schema. Every key point lists the numbered sources behind it, and each number in a key point (other than single digits and years) is looked up on the page it cites.
- **Flow B, page to brief:** turn one page into a content brief (angle, key points with a supporting quote, article outline, slide plan, FAQ). Every supporting quote is checked word for word against the page.

## Tabstack calls

| Flow | Step | Call |
|---|---|---|
| A | Research | `client.agent.research({ query, mode: "fast" })`, then `complete.report` and `metadata.citedPages` |
| A | Outline | `client.generate.json({ url: citedPages[0].url, json_schema, instructions })`, with the report and the numbered source list inside `instructions` |
| A | Fact check | `client.extract.markdown({ url })` on each page a numeric key point cites |
| B | Brief | `client.generate.json({ url, json_schema, instructions })` |
| B | Quote check | `client.extract.markdown({ url, content: "full" })` on the same page |

`/generate/json` takes a URL and has no separate text input, so Flow A passes the research report and the source list in `instructions` (capped at 20,000 characters; longer notes are cut and marked) and uses the top cited page as the URL.

Code: [src/flow-a.ts](src/flow-a.ts), [src/flow-b.ts](src/flow-b.ts), [src/schemas.ts](src/schemas.ts) (the outline and brief schemas), [src/lib.ts](src/lib.ts) (the calls, schema validation, text normalization for the checks), [src/run.ts](src/run.ts).

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start               # Flow A on the default topic and Flow B on 3 pages, in parallel
npm run balanced        # adds Flow A in balanced research mode
```

Options (environment): `TOPIC`, `URLS` (comma-separated). The default run made 1 fast research call (250), 4 `/generate/json` calls (100 each) and 5 `/extract/markdown` calls (10 each): 700 credits at the [pricing page](https://docs.tabstack.ai/pricing) rates. Output in `out/`: `outline.json`, `brief-<page>.json`, `summary.json`, `run-log.json`. The exit code is 1 if the schema, section count, source numbers or quote checks fail. The number lookup is reported in `summary.json` (`numbers_unsupported`) and does not change the exit code.

## Expected output

From a live run of `npm start` (15.2 s):

```text
[B] en-Content_marketing: schema errors 0, verbatim quotes 5/5
[B] react-learn: schema errors 0, verbatim quotes 6/6
[B] developer-Caching: schema errors 0, verbatim quotes 6/6
[A] research done in 9900 ms, 9 cited pages, actions=1
[A] outline: 5 sections, 15 points, schema errors 0, invalid source ids 0
WORKING: all checks passed
```

```json
{
  "a": {
    "sections": 5,
    "key_points": 15,
    "invalid_source_ids": [],
    "all_sources_cited": true,
    "numbers_checked": 4,
    "numbers_in_cited_page": 4,
    "numbers_unsupported": 0
  }
}
```

A key point from the outline, with its source resolved to a URL ([sample-output/outline.json](sample-output/outline.json)):

```json
{
  "claim": "In 2026, 94% of business buyers report using AI in their buying process.",
  "source_ids": [1],
  "sources": ["https://graph.digital/guides/ai-visibility/measuring-success"]
}
```

A key point from a brief, with its quote checked against the page ([sample-output/brief-react-learn.json](sample-output/brief-react-learn.json)):

```json
{
  "point": "React applications are built using components, which are self-contained parts of the user interface with their own logic and appearance.",
  "supporting_quote": "React apps are made out of components. A component is a piece of the UI (user interface) that has its own logic and appearance."
}
```

## What this does and does not cover

- It covers structured, cited content JSON from a topic or a page, with checks for schema, source numbers, numbers in claims, and verbatim quotes.
- `/research` returns markdown. The structured outline comes from a second call to `/generate/json`, which needs a URL, so the report rides in `instructions` and is cut at 20,000 characters.
- A source number in the outline points at a cited page; the check confirms the number appears on that page, not that the page supports the whole claim. Read the sources before publishing.
- The quote check normalizes markdown links, footnote markers and dashes before comparing, because `/extract/markdown` can write an em dash as `--`.
- The outline is a draft for a writer. Drafting the article, editing and publishing stay in your stack.

## Docs

- [Research guide](https://docs.tabstack.ai/guides/research)
- [Generate JSON](https://docs.tabstack.ai/guides/how-to-generate-json)
- [Schema design](https://docs.tabstack.ai/guides/schema-design)
- [Markdown extraction](https://docs.tabstack.ai/guides/how-to-use-markdown-endpoint)
- [Claim verification example](https://docs.tabstack.ai/examples/claim-verification)
