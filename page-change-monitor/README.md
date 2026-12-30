# Page change monitor with a JSON diff feed

Watch a list of pages (menus, pricing pages, listings) and get a feed of what changed since the last run: items added, items removed, and fields that changed, keyed by a stable field such as the URL or name. Built for teams that track competitor pricing, public agendas, listings or catalogs and want changes as data, not screenshots.

Each page is read into a fixed JSON schema, stored as a snapshot, and compared with the last good snapshot. A markdown hash skips the structured read when a page has not changed. The defaults are 8 pages: a restaurant menu, two pricing pages, a city council agenda, a NIST news list, the Hacker News front page, a Federal Register agency page, and a test bookstore as a control.

Docs page: [Monitor pages for changes](https://docs.tabstack.ai/use-cases/page-monitor)

## When to use this

Tabstack's `/extract/json` reads a page into the same schema every run, so a diff compares items, not HTML. `/extract/markdown` at 10 credits gives a cheap change gate. The provenance headers (`X-Tabstack-Origin-Status`, `X-Tabstack-Final-Url`) let the script refuse a read that is not the page it asked for, so a bot check or an error page never turns into an "everything was removed" diff.

Tabstack has no scheduler, webhook or stored history. Scheduling (cron or a job runner), snapshot storage and alerting are this script's job; it uses local files. `/extract/json` output can differ between two reads of the same page, so confirm a reported change against the page before acting on it. Pages behind a login are out of reach.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/page-change-monitor
npm install
export TABSTACK_API_KEY=your-key
```

## Run

Run it twice: the first run stores a baseline, the second produces a diff.

```bash
npm start                             # all targets
npm start                             # again, for a diff
npm start -- hn-front books-control   # only these ids
npm start -- --no-gate                # always call /extract/json
```

Output: `runs/<runId>.json` (every target with status, provenance, shape check and diff), `runs/<runId>.diff.json` (only the pages that changed), and `state/` (the latest good snapshot per page, plus every snapshot by run).

## Expected output

The first `npm start`, from a live run:

```text
target                     status       items   ms     origin cache   shape       md    diff (+ / - / ~)
sweetgreen-menu            good         48      6424   200    bypass  -           -     first good snapshot; baseline stored
github-pricing             good         3       1477   200    bypass  -           -     first good snapshot; baseline stored
...
federalregister-epa        offsite      2       1783   200    bypass  -           -     served from https://unblock.federalregister.gov; snapshot kept, no diff
books-control              good         20      4271   200    bypass  -           -     first good snapshot; baseline stored
wrote runs/2026-12-29T21-20-35Z.json and runs/2026-12-29T21-20-35Z.diff.json (0 pages changed)
```

The second `npm start`, one minute later:

```text
target                     status       items   ms     origin cache   shape       md    diff (+ / - / ~)
sweetgreen-menu            unchanged-md         1214                  -           same  markdown hash unchanged; extract.json skipped
github-pricing             unchanged-md         942                   -           same  markdown hash unchanged; extract.json skipped
vercel-pricing             unchanged-md         957                   -           same  markdown hash unchanged; extract.json skipped
portland-council-meetings  unchanged-md         585                   -           same  markdown hash unchanged; extract.json skipped
nist-csrc-news             unchanged-md         509                   -           same  markdown hash unchanged; extract.json skipped
hn-front                   good         30->30  6695   200    bypass  same        new   2 / 2 / 0
federalregister-epa        offsite      0       1345   200    bypass  -           -     served from https://unblock.federalregister.gov; snapshot kept, no diff
books-control              unchanged-md         787                   -           same  markdown hash unchanged; extract.json skipped
wrote runs/2026-12-29T21-21-39Z.json and runs/2026-12-29T21-21-39Z.diff.json (1 pages changed)
```

A diff entry from an earlier live run ([sample-output/diff-excerpt.json](sample-output/diff-excerpt.json), one added item left out):

```json
{
  "id": "hn-front",
  "url": "https://news.ycombinator.com/",
  "sameChecksum": false,
  "added": [
    { "date": null, "price_usd": null, "title": "Unbricking a Fiio Echo Mini", "url": "https://anarc.at/blog/2026-12-26-fiio-unbrick/" }
  ],
  "removed": [
    { "date": null, "price_usd": null, "title": "ReBIOS: Get legacy BIOS back on UEFI-only systems", "url": "https://github.com/ReBIOS-Project/ReBIOS" }
  ],
  "changed": [
    {
      "key": "https://arxiv.org/abs/2609.16720",
      "field": "title",
      "from": "Discovery of radio emission from the exoplanet β Pictoris b",
      "to": "Discovery of radio emission from the exoplanet ̓ Pictoris b"
    }
  ]
}
```

Two of these entries are read differences, not page changes. In the sample, the page still showed `β`; `/extract/json` returned another character in its place. In the second live run above, one story came back with a relative URL (`item?id=51109643`) on one read and an absolute URL on the other, so the diff counted it as both removed and added. The full run record is in [sample-output/run-excerpt.json](sample-output/run-excerpt.json).

## Python

`python/monitor.py` is the monitor from the docs page in Python: a markdown hash gate, `extract.json` into a fixed schema, guards on origin status, final host and empty lists, and a keyed diff. It writes `monitor-state/` and `changes.json` in the folder you run it from. The code is explained on [Monitor pages and send a change feed](https://docs.tabstack.ai/use-cases/page-monitor).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/page-change-monitor
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/monitor.py   # run it twice: the first run stores a baseline
```

In live runs the first run cost 180 credits, a run where nothing changed 30, and a run where one page changed 80.

## Cost per run

| Call | When | Credits |
|---|---|---|
| `/extract/markdown` (change gate) | Every page, every run | 10 |
| `/extract/json` (structured read) | First run, and any page whose markdown changed | 50 |

For the 8 defaults: the first run cost 480 credits (8 × 60); the second run cost 180 (8 × 10, plus 2 structured reads). `--no-gate` costs 60 per page every run. At the [pricing page](https://docs.tabstack.ai/pricing) rates.

## How it works

1. **Gate.** `client.extract.markdown({ url, effort, nocache: true }).withResponse()` returns the page as markdown. The script hashes it; if the hash matches the last snapshot, it skips the structured read.
2. **Read.** `client.extract.json({ url, json_schema, effort, nocache: true }).withResponse()` returns the page as a list of items in one of three schemas (`menu`, `pricing`, `listing`).
3. **Guard.** A non-2xx `X-Tabstack-Origin-Status`, a final URL on another host, or an empty list never replaces the last good snapshot. After three runs in a row without a good read, the run prints an `ALERT` for that page; the count is in `state/misses.json` (`monitor-state/_misses.json` for `python/monitor.py`). A `401` or `402` stops the run.
4. **Diff.** A keyed list diff compares the new items with the last good snapshot, skipping fields listed in `ignoreFields`, and checks the schema shape for drift.

Code: [src/run.ts](src/run.ts) (run loop and guards), [src/targets.ts](src/targets.ts) (pages, key fields, ignored fields), [src/schemas.ts](src/schemas.ts) (the three schemas), [src/diff.ts](src/diff.ts) (keyed diff), [src/shape.ts](src/shape.ts) (schema drift check), [src/tabstack.ts](src/tabstack.ts) (the two calls).

## Change it for your data

- **Pages:** edit the list in `src/targets.ts`. Each target has an `id`, a `kind` (`menu`, `pricing` or `listing`), a `url`, an `effort`, and optional `ignoreFields`.
- **Fields that change on every load** (such as "3 hours ago"): list them in that target's `ignoreFields`, as `hn-front` does with `date`.
- **New page types:** add a schema in `src/schemas.ts` and a key field for the diff.
- **Schedule:** run `npm start` from cron or a job runner, and send `runs/<runId>.diff.json` to your alerting.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `Set TABSTACK_API_KEY first.` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `ALERT run stopped at <id>, the rest was not checked: 401 Unauthorized - Invalid token` | The key is wrong or revoked | Copy the key again from the console |
| `ALERT run stopped at <id>, the rest was not checked: 402 ...` | The account is out of credits. The run stops, keeps every snapshot and exits 1 | Add credits in the console, then run again |
| `ALERT <id>: no good read in 3 runs; its snapshot is getting old` | The page was blocked, empty or unreadable three runs in a row | Open the page, then see [When a site blocks a read](https://docs.tabstack.ai/production/blocked-pages) |
| `offsite ... served from <host>; snapshot kept, no diff` | The site answered with a page on another host, such as a bot check | The guard is working; that page never produces a diff. The Federal Register target does this on every run |
| `first good snapshot; baseline stored` on every run | `state/` was deleted or the run happens in a new folder | Keep `state/` between runs |
| An item shows as both removed and added | The diff key came back in a different form on two reads, such as a relative and an absolute URL | Confirm against the page; normalize the key before diffing, for example by resolving relative URLs against the page URL. `ignoreFields` does not apply to the key |

## Docs

- [Monitor pages for changes](https://docs.tabstack.ai/use-cases/page-monitor)
- [Monitor pages guide](https://docs.tabstack.ai/guides/monitor-pages)
- [Extract JSON](https://docs.tabstack.ai/guides/extract-json)
- [Schema design](https://docs.tabstack.ai/guides/schema-design)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Production reliability](https://docs.tabstack.ai/guides/production-reliability)
