# Company research into a CRM record

Turn a company domain into a JSON record of firmographics, headcount, funding, recent news and tech signals, shaped for a CRM upsert, where every fact carries the URL it came from. Built for sales, RevOps and GTM engineers who enrich accounts and need to show where each value came from.

Docs page: [Enrich a CRM record with company research](https://docs.tabstack.ai/use-cases/company-research)

## When to use this

Tabstack reads the company's homepage into a fixed schema with `/extract/json` and runs a fast `/research` call for facts the homepage does not state (headcount, funding, news), with a cited page behind each one. A fact with a value but no source URL is set to null and listed in `dropped_unsourced`, so nothing unsourced reaches the record.

It does not return people or contact data, read pages behind a login, or write to your CRM: the `crm_upsert` object uses HubSpot-style property names, and the upsert is yours to call. Fast research gives no reliability score per page, many cited pages are data aggregators, and figures such as headcount can differ between two runs. Review sources before a record goes into a CRM. For contact data or a licensed firmographics feed, use a data provider alongside this.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/company-research-to-crm
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start                       # the 3 domains in domains.txt
npm start -- example.com        # or any domains as arguments
```

Output: `out/<domain>.json` per company and `out/run-summary.json`. The exit code is 1 if any record has a non-null fact without an http(s) source.

## Expected output

`npm start`, from a live run:

```text
mozilla.ai: homepage 402 ms, research 17431 ms, 7 cited, news 3, problems 0
mozilla.org: homepage 365 ms, research 19966 ms, 4 cited, news 2, problems 0
thunderbird.net: homepage 403 ms, research 21921 ms, 6 cited, news 3, problems 0
{
  "wall_clock_ms": 21990,
  "fill_rate": {
    "industry": "2/3",
    "size": "3/3",
    "funding": "1/3",
    "news_any": "3/3",
    "news_items_total": 8,
    "tech_signals": "3/3"
  },
  "records_valid": "3/3",
  "errors": 0,
  "credits": 900
}
```

Two facts from `out/thunderbird.net.json` in that run, one from each call:

```json
"employees": {
  "value": { "text": "68", "estimate": 68 },
  "sources": ["https://linkedin.com/company/thunderbird-email"],
  "method": "research"
},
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

## Python

`python/enrich.py` is the single-domain script from the docs page in Python: homepage facts sourced to the final URL Tabstack read, and research facts sourced to their cited pages. The code is explained on [Enrich a CRM record with company research](https://docs.tabstack.ai/use-cases/company-research).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/company-research-to-crm
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/enrich.py                # or: python python/enrich.py example.com
```

A live run for one domain cost 300 credits. The batch run and the CRM mapping are TypeScript only.

## Cost per run

| Call | Per domain | Credits |
|---|---|---|
| `/extract/json` on the homepage | 1 | 50 |
| `/research`, fast mode | 1 action | 250 |
| **Per domain** | | **300** |

The default 3 domains cost 900 credits, at the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

1. For each domain, two calls run in parallel, 3 domains at a time.
2. `client.extract.json({ url: "https://<domain>", json_schema }).withResponse()` reads the homepage into name, description, industry, categories, headquarters, products, technologies, integrations, docs URL and GitHub org. The `X-Tabstack-Final-Url` header becomes the source URL of every homepage fact.
3. `client.agent.research({ query, mode: "fast" })` returns a report written as labeled lines (ownership, employees, total funding, last round, 3 news items). Each line's `[n]` markers resolve to `citedPages[n-1].url`, which becomes that fact's source. If the report ignores the format, the code retries once.
4. The merge step validates every fact, nulls any value without a source, and builds `crm_upsert`.

Code: [src/homepage.ts](src/homepage.ts) (schema and extract call), [src/research.ts](src/research.ts) (query, parser, retry), [src/enrich.ts](src/enrich.ts) (merge, `crm_upsert`, run summary), [src/record.ts](src/record.ts) (record shape and validation).

## Change it for your data

- **Domains:** replace the lines in `domains.txt`, or pass domains as arguments.
- **Homepage fields:** edit the schema in `src/homepage.ts`.
- **Research fields:** edit the query and the line parser in `src/research.ts`. Keep the labeled-line format, since `/research` returns markdown, not JSON.
- **CRM properties:** edit the `crm_upsert` mapping in `src/enrich.ts`, then send it to your CRM's upsert API.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `Set TABSTACK_API_KEY first.` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `ERROR 401 401 Unauthorized - Invalid token` | The key is wrong or revoked | Copy the key again from the console |
| `Check the owner: <domain> now leads to <url>` | The site redirects to another host: a new owner's site after a sale, or another address of the same company | If it is another company, check who owns this one now before the record goes into the CRM |
| A fact is null and listed in `dropped_unsourced` | The report cited it with a marker that matches no cited page | Expected; the record keeps only sourced facts. Rerun, or read the cited pages yourself |
| `funding` fields are null | The company has no funding history the research found (a nonprofit, for example) | Expected; `mozilla.org` returns null funding |

## Docs

- [Enrich a CRM record with company research](https://docs.tabstack.ai/use-cases/company-research)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Extract JSON](https://docs.tabstack.ai/guides/extract-json)
- [Schema design](https://docs.tabstack.ai/guides/schema-design)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
