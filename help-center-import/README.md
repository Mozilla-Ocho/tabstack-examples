# Help center import for a support bot

Import a help center and a PDF as clean markdown chunks with source URLs, ready for a support bot to embed and cite. Built for teams that run a support agent or RAG pipeline over their own help content.

The script starts from the help center's index page, finds the article URLs itself, reads 25 articles and one PDF, and writes heading-based chunks to `out/chunks.jsonl`. The default target is the [Signal Support](https://support.signal.org/hc/en-us) help center (Zendesk, about 160 English articles) and Signal's [X3DH specification PDF](https://signal.org/docs/specifications/x3dh/x3dh.pdf).

Docs page: [Import a help center into your support agent](https://docs.tabstack.ai/use-cases/help-center-import)

## When to use this

Tabstack's `/extract/markdown` turns each page, and a PDF by URL, into markdown without navigation or footer, and returns provenance headers (retrieved-at, checksum, origin status, cache) that this script stores on every chunk. That gives a support bot a source URL and a fetch time for each answer.

Tabstack has no endpoint that lists a site's URLs. Discovery here is the script's own code, written for Zendesk's URL layout; another help center platform needs new link rules. Uploaded files need their own pipeline, since PDFs are read by URL. Embedding, storage and a refresh schedule stay in your stack. For a help center behind a login, export the content from the platform's API instead.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/help-center-import
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start
```

Output in `out/`: `chunks.jsonl` (one chunk per line with `source_url`, `title`, `heading_path`, `page` for the PDF, `text`, `retrieved_at`, `checksum`, `trace_id`), `pages/<id>.md` (each page read), `report.json` (counts, latency, cache states), `calls.json` (every call with its headers).

## Expected output

`npm start`, from a live run (`out/report.json` trimmed to the main fields):

```text
index: 5 categories
categories: 5 sections
sections: 163 distinct articles discovered
picked 25 articles; reading them and 1 PDF
```

```json
{
  "wall_seconds": 12,
  "discovery": { "categories": 5, "sections": 5, "articles_discovered": 163, "calls": 14 },
  "import": { "articles_read": 25, "pdf_read": true, "chunks": 152 },
  "calls": { "total": 40, "ok": 40, "failed": 0 },
  "credits_estimated": 400,
  "latency_ms": { "discovery": { "p50": 1090 }, "articles": { "p50": 803 }, "pdf": { "p50": 499 } },
  "cache_states": { "bypass": 40 }
}
```

A PDF chunk with its page number ([sample-output/chunks-excerpt.jsonl](sample-output/chunks-excerpt.jsonl)):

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

## Python

`python/import_help_center.py` is the import from the docs page in Python: it reads the index and category pages, then the first 10 articles and the X3DH PDF, and writes `chunks.jsonl` in the folder you run it from. It is shorter than the TypeScript example and imports 10 articles, not every section. The code is explained on [Import a help center into your support agent](https://docs.tabstack.ai/use-cases/help-center-import).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/help-center-import
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/import_help_center.py
```

A live run made 17 markdown calls: 170 credits.

## Delete the chunks of removed articles

```bash
npm run prune-removed            # check every stored page in out/chunks.jsonl
npm run prune-removed -- <url>   # only the URLs discovery no longer finds
python python/prune.py           # the same for chunks.jsonl from the Python import
```

It reads each page once at `effort: "max"` (10 credits) and deletes its chunks only when the site answers `404` or `410`, or the call returns `url not found`. A page that is blocked or fails to load keeps its chunks. The code is explained on [Keep it current](https://docs.tabstack.ai/use-cases/help-center-import#keep-it-current).

## Cost per run

| Call | Count | Credits |
|---|---|---|
| `/extract/markdown`, discovery (index, category and section pages) | 14 | 140 |
| `/extract/markdown`, articles | 25 | 250 |
| `/extract/markdown`, PDF | 1 | 10 |
| **Total** | **40** | **400** |

At the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

1. **Discover.** `client.extract.markdown({ url, content: "full", metadata: true, nocache: true })` on the index, category and section pages. `content: "full"` keeps navigation links, so the script collects article URLs from the markdown and follows `?page=N` pagination.
2. **Read.** The same call with `content: "main"` on each article and the PDF. `content: "main"` returns the article body without navigation, footer or language switcher. The PDF comes back with `<!-- PAGE n -->` markers.
3. **Keep provenance.** Every call uses `.withResponse()` to keep `x-trace-id` and the `X-Tabstack-*` headers on each chunk.
4. **Chunk.** The chunker splits on headings (including bold-only lines, which Zendesk articles use as sub-headings), caps chunks at 1,800 characters on paragraph boundaries, and carries the PDF page number.

Code: [src/import.ts](src/import.ts). Discovery is about 70 lines of Zendesk-specific link rules.

## Change it for your data

| Variable | Default | What it sets |
|---|---|---|
| `HELP_CENTER_INDEX` | `https://support.signal.org/hc/en-us` | The help center index page |
| `HELP_CENTER_PDF` | Signal's X3DH PDF | One PDF to import by URL |
| `ARTICLE_TARGET` | `25` | Articles to read |
| `CONCURRENCY` | `4` | Calls in flight at once |

```bash
HELP_CENTER_INDEX=https://support.example.com/hc/en-us ARTICLE_TARGET=50 npm start
```

A non-Zendesk help center needs new link rules in the discovery functions of `src/import.ts`.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `Set TABSTACK_API_KEY first.` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `FAIL discover:index https://support.signal.org/hc/en-us: AuthenticationError 401 401 Unauthorized - Invalid token`, then `Error: index page could not be read` | The key is wrong or revoked | Copy the key again from the console |
| `Error: index page could not be read` with no 401 before it | The index URL did not return a page | Check `HELP_CENTER_INDEX` in a browser |
| `index: 0 categories` and `sections: 0 distinct articles discovered` | The index page is not on Zendesk's URL layout, so no link rule matches | Write link rules for your platform in `src/import.ts` |
| A table comes back as run-on text | HTML tables can come back as run-on text instead of a markdown table; one Signal article did in a test run | Check tables in the pages you import, in `out/pages/` |

## Docs

- [Import a help center into your support agent](https://docs.tabstack.ai/use-cases/help-center-import)
- [Extract markdown](https://docs.tabstack.ai/guides/extract-markdown)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Knowledge base refresh example](https://docs.tabstack.ai/examples/knowledge-base-refresh)
- [Rate limits](https://docs.tabstack.ai/production/rate-limits)
