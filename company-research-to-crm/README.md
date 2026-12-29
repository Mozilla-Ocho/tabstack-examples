# Company research into a CRM record

Give it a company domain and it returns a JSON record of firmographics, headcount, funding, recent news and tech signals, shaped for a CRM upsert. Every fact carries the URL it came from. A fact with a value but no source URL is set to null and listed in `dropped_unsourced`, so nothing unsourced reaches the record.

## Tabstack calls

For each domain, two calls run in parallel (3 domains at a time):

| Step | Call | What it returns |
|---|---|---|
| Homepage | `client.extract.json({ url: "https://<domain>", json_schema })` with `.withResponse()` | Name, description, industry, categories, headquarters, products, technologies and integrations the page names, docs URL, GitHub org. `X-Tabstack-Final-Url` becomes the source URL of every homepage fact. |
| Research | `client.agent.research({ query, mode: "fast" })` | A report written as labeled lines (ownership, employees, total funding, last round, 3 news items). Each line's `[n]` markers resolve to `citedPages[n-1].url`, which becomes that fact's source. |

Code: [src/homepage.ts](src/homepage.ts) (schema and extract call), [src/research.ts](src/research.ts) (query, parser, one retry when the report ignores the format), [src/enrich.ts](src/enrich.ts) (merge, `crm_upsert`, run summary), [src/record.ts](src/record.ts) (the record shape and its validation).

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start                       # the domains in domains.txt
npm start -- example.com        # or any domains as arguments
```

Output: `out/<domain>.json` per company and `out/run-summary.json`. The exit code is 1 if any record has a non-null fact without an http(s) source. Each domain costs 300 credits (one `/extract/json` at 50, one fast research at 250) at the [pricing page](https://docs.tabstack.ai/pricing) rates. The defaults are three Mozilla domains; replace `domains.txt` with your own.

## Expected output

From a live run of `npm start`:

```text
thunderbird.net: homepage 2219 ms, research 17952 ms, 7 cited, news 3, problems 0
mozilla.ai: homepage 3181 ms, research 20439 ms, 6 cited, news 3, problems 0
mozilla.org: homepage 1986 ms, research 25011 ms, 3 cited, news 3, problems 0
{
  "wall_clock_ms": 25013,
  "fill_rate": { "industry": "2/3", "size": "2/3", "funding": "1/3", "news_any": "3/3", "news_items_total": 9, "tech_signals": "3/3" },
  "records_valid": "3/3",
  "errors": 0,
  "credits": 900
}
```

Two facts from `out/thunderbird.net.json`, one from each call:

```json
"recent_news": [
  {
    "value": { "date": "2026-12-04", "headline": "Our next chapter: Thunderbird Technologies Corporation" },
    "sources": ["https://blog.thunderbird.net/2026/12/our-next-chapter-thunderbird-technologies-corporation"],
    "method": "research"
  }
],
"tech_signals": {
  "value": {
    "technologies_named": ["Windows", "Linux", "macOS", "Android"],
    "integrations_named": ["Google Play", "F-Droid"],
    "public_api": false,
    "developer_docs_url": null,
    "github_org": "thunderbird/thunderbird-website"
  },
  "sources": ["https://www.thunderbird.net/en-US/"],
  "method": "extract.json"
}
```

A full record with its `crm_upsert` object: [sample-output/mozilla.ai.json](sample-output/mozilla.ai.json).

## What this does and does not cover

- It covers company-level facts with a source URL on each one, ready to map onto CRM properties. The `crm_upsert` object uses HubSpot-style property names; this example writes JSON files and calls no CRM.
- Review the sources before a record goes into a CRM. Fast research returns no relevance or reliability score per page, many cited pages are data aggregators rather than the company's own pages, and figures such as headcount and funding can differ between two runs of the same query.
- A report can cite a fact with a marker that matches no cited page. The parser treats that fact as unsourced and drops it.
- `/research` returns markdown, not JSON. Fields come from labeled lines in the report, and every value is text the code normalizes.
- No people or contact data. Signed-in pages are out of reach.
- Tech signals are what a homepage states. `/extract/json` reads page content, not script tags or response headers.
- A domain with no funding history (a nonprofit, for example) comes back with null funding fields, as `mozilla.org` did above.

## Docs

- [Research guide](https://docs.tabstack.ai/guides/research)
- [Extract JSON](https://docs.tabstack.ai/guides/how-to-extract-json)
- [Schema design](https://docs.tabstack.ai/guides/schema-design)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
