# Page change monitor with a JSON diff feed

Watch a list of pages (menus, pricing pages, listings) and get a feed of what changed since the last run: items added, items removed, and fields that changed, keyed by a stable field such as the URL or name. Each page is read into a fixed JSON schema, stored as a snapshot, and compared with the last good snapshot. A cheap markdown hash skips the structured read when a page has not changed.

The defaults are 8 pages: a restaurant menu, two pricing pages, a city council agenda, a NIST news list, the Hacker News front page, a Federal Register agency page, and a test bookstore as a control.

## Tabstack calls

| Step | Call | Credits | Why |
|---|---|---|---|
| Change gate | `client.extract.markdown({ url, effort, nocache: true }).withResponse()` | 10 | The script hashes the markdown. If the hash matches the last snapshot, it skips the structured read. |
| Read | `client.extract.json({ url, json_schema, effort, nocache: true }).withResponse()` | 50 | The page as a list of items in one of three schemas (`menu`, `pricing`, `listing`) in [src/schemas.ts](src/schemas.ts) |

`.withResponse()` gives the `X-Tabstack-*` headers. The script uses `X-Tabstack-Origin-Status` and `X-Tabstack-Final-Url` to refuse a read that is not the page it asked for: a non-2xx origin, a 200 from another host (a bot check), or an empty list never replaces the last good snapshot, so a blocked read cannot turn into an "everything was removed" diff.

Code: [src/run.ts](src/run.ts) (the run loop and guards), [src/targets.ts](src/targets.ts) (the pages, key fields, fields to ignore), [src/diff.ts](src/diff.ts) (keyed list diff), [src/shape.ts](src/shape.ts) (schema drift check), [src/tabstack.ts](src/tabstack.ts) (the two calls).

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start                             # all targets
npm start -- hn-front books-control   # only these ids
npm start -- --no-gate                # always call /extract/json
```

Run it twice: the first run stores a baseline, the second produces a diff. Schedule it with cron or any job runner. The first run of the 8 defaults costs about 480 credits; later runs cost 10 per page plus 50 per page whose markdown changed, at the [pricing page](https://docs.tabstack.ai/pricing) rates.

Output: `runs/<runId>.json` (every target with status, provenance, shape check and diff), `runs/<runId>.diff.json` (only the pages that changed), and `state/` (the latest good snapshot per page, plus every snapshot by run).

## Expected output

A later run, from a live `npm start`:

```text
target                     status       items   ms     origin cache   shape       md    diff (+ / - / ~)
sweetgreen-menu            unchanged-md         1341                  -           same  markdown hash unchanged; extract.json skipped
github-pricing             unchanged-md         1274                  -           same  markdown hash unchanged; extract.json skipped
vercel-pricing             unchanged-md         1770                  -           same  markdown hash unchanged; extract.json skipped
portland-council-meetings  unchanged-md         628                   -           same  markdown hash unchanged; extract.json skipped
nist-csrc-news             unchanged-md         1417                  -           same  markdown hash unchanged; extract.json skipped
hn-front                   good         30->30  4993   200    bypass  same        new   3 / 3 / 1
federalregister-epa        offsite      2       1824   200    bypass  -           -     served from https://unblock.federalregister.gov; snapshot kept, no diff
books-control              unchanged-md         768                   -           same  markdown hash unchanged; extract.json skipped

wrote runs/2026-12-29T20-25-23Z.json and runs/2026-12-29T20-25-23Z.diff.json (1 pages changed)
```

From the diff feed ([sample-output/diff-excerpt.json](sample-output/diff-excerpt.json), one added item left out):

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

The `changed` entry is not a change on the page: the page still showed `β`. On this read, `/extract/json` returned a different character in its place. The full run record is in [sample-output/run-excerpt.json](sample-output/run-excerpt.json).

## What this does and does not cover

- It covers scheduled reads of pages that need no login, a keyed diff between runs, guards against blocked or offsite reads, and a cheap gate that skips unchanged pages.
- Tabstack has no scheduler, webhook or stored history. Scheduling, snapshot storage and alerting are this script's job (it uses local files).
- `/extract/json` output can differ between two reads of the same page: a field can come back in a different form, or a character can change, as in the sample above. Confirm a reported change against the page before acting on it. The markdown gate cuts this noise, because an unchanged page is not re-extracted.
- Some sites answer automated reads with a bot check. The Federal Register target is served from another host on every run, so it never produces a diff; the guard reports it as `offsite`.
- Fields that change on every load by design, such as "3 hours ago", need to be listed in `ignoreFields` for that target.
- Pages behind a login are out of reach.

## Docs

- [Extract JSON](https://docs.tabstack.ai/guides/how-to-extract-json)
- [Schema design](https://docs.tabstack.ai/guides/schema-design)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Price monitor example](https://docs.tabstack.ai/examples/price-monitor)
- [Production reliability](https://docs.tabstack.ai/guides/production-reliability)
