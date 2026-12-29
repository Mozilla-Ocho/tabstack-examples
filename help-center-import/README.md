# Help center import for a support bot

Import a help center as clean markdown chunks with source URLs, ready for a support agent to embed and cite. The script starts from the help center's index page, finds the article URLs itself, reads 25 articles and one PDF, and writes heading-based chunks to `out/chunks.jsonl`.

The default target is the [Signal Support](https://support.signal.org/hc/en-us) help center (Zendesk, about 160 English articles) and Signal's [X3DH specification PDF](https://signal.org/docs/specifications/x3dh/x3dh.pdf).

## Tabstack calls

Every call is `/extract/markdown`, 10 credits each:

| Step | Call | Why |
|---|---|---|
| Discover | `client.extract.markdown({ url, content: "full", metadata: true, nocache: true })` on the index, category and section pages | `content: "full"` keeps navigation links, so the script can collect article URLs from the markdown and follow `?page=N` pagination |
| Read | The same call with `content: "main"` on each article and the PDF | `content: "main"` returns the article body without navigation, footer or language switcher. The PDF comes back with `<!-- PAGE n -->` markers. |

Each call uses `.withResponse()` to keep `x-trace-id` and the `X-Tabstack-*` provenance headers (retrieved-at, checksum, origin status, cache) on every chunk.

Code: [src/import.ts](src/import.ts). Discovery is about 70 lines of Zendesk-specific link rules; the chunker splits on headings (including bold-only lines, which Zendesk articles use as sub-headings), caps chunks at 1,800 characters on paragraph boundaries, and carries the PDF page number.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start
```

Options (environment): `HELP_CENTER_INDEX`, `HELP_CENTER_PDF`, `ARTICLE_TARGET` (default 25), `CONCURRENCY` (default 4). One run is 40 calls, about 400 credits at the [pricing page](https://docs.tabstack.ai/pricing) rates.

Output in `out/`: `chunks.jsonl` (one chunk per line with `source_url`, `title`, `heading_path`, `page` for the PDF, `text`, `retrieved_at`, `checksum`, `trace_id`), `pages/<id>.md` (each page read), `report.json` (counts, latency, cache states), `calls.json` (every call with its headers).

## Expected output

From a live run of `npm start` ([sample-output/report-excerpt.json](sample-output/report-excerpt.json), `pages` trimmed to 4 entries):

```text
index: 5 categories
categories: 5 sections
sections: 163 distinct articles discovered
picked 25 articles; reading them and 1 PDF
```

```json
{
  "wall_seconds": 12.5,
  "discovery": { "categories": 5, "sections": 5, "articles_discovered": 163, "calls": 14 },
  "import": { "articles_read": 25, "pdf_read": true, "chunks": 152 },
  "calls": { "total": 40, "ok": 40, "failed": 0 },
  "credits_estimated": 400,
  "latency_ms": { "discovery": { "p50": 1221 }, "articles": { "p50": 984 }, "pdf": { "p50": 667 } },
  "cache_states": { "bypass": 40 }
}
```

A PDF chunk, with its page number ([sample-output/chunks-excerpt.jsonl](sample-output/chunks-excerpt.jsonl)):

```json
{
  "source_url": "https://signal.org/docs/specifications/x3dh/x3dh.pdf",
  "source_type": "pdf",
  "title": "The X3DH Key Agreement Protocol",
  "heading_path": ["Contents", "1\\. Introduction"],
  "page": 2,
  "text": "This document describes the \"X3DH\" (or \"Extended Triple Diffie-Hellman\") key agreement protocol. ..."
}
```

## What this does and does not cover

- It covers turning a help center and a PDF into chunks with a source URL, a fetch timestamp and a checksum on each.
- Tabstack has no endpoint that lists a site's URLs. URL discovery is this script's own code, written for Zendesk's URL layout; another help center platform needs new rules. Discovery used 14 of the 40 calls.
- HTML tables can come back as run-on text instead of a markdown table. In this run, a comparison table in one Signal article did. The PDF's table came back as a pipe table. Check tables in the pages you import.
- The PDF's table of contents is a top-level heading, so later PDF chunks carry "Contents" as the first entry of `heading_path`.
- PDFs are read by URL. An uploaded file needs its own pipeline.
- Embedding, storage and a refresh schedule stay in your stack.

## Docs

- [Markdown extraction](https://docs.tabstack.ai/guides/how-to-use-markdown-endpoint)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Knowledge base refresh example](https://docs.tabstack.ai/examples/knowledge-base-refresh)
- [Rate limits](https://docs.tabstack.ai/production/rate-limits)
