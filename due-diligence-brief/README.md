# Due diligence brief with cited sources

Screen a company for adverse media and enforcement history, then read two primary documents (an enforcement filing PDF and a utility tariff PDF) into structured fields. The script writes a markdown brief for an investigator: a cited findings paragraph, a source table that marks official domains, the extracted filing and tariff fields, and a provenance table that checks the bytes Tabstack read against a copy the script downloads itself.

The defaults screen Wells Fargo & Company, read the CFPB's 2022 consent order PDF, and read a New Mexico utility rate schedule PDF.

## Tabstack calls

| Step | Call | What it returns |
|---|---|---|
| Screen | `client.agent.research({ query, mode: "fast", nocache: true })` | A report on enforcement actions, penalties and litigation, with `[n]` markers that map to `citedPages[n-1]` |
| Filing | `client.extract.json({ url, json_schema, nocache: true }).withResponse()` | Respondent, agency, proceeding number, order date, penalty, laws violated, products affected |
| Tariff | The same call with a rate-row schema | Every charge row with program, season, period, amount and unit |
| Text check | `client.extract.markdown({ url, nocache: true }).withResponse()` on each PDF | The PDF text, used to confirm each extracted amount appears in the document |
| Deep review | `client.extract.json` on the first official source the research cited | The enforcement actions that page lists |

`.withResponse()` returns the `X-Tabstack-*` provenance headers (final URL, origin status, retrieved-at, cache, checksum). The script downloads each PDF itself and compares its SHA-256 with `X-Tabstack-Checksum`.

Code: [src/run.ts](src/run.ts).

## Prerequisites

- Node.js 20 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start
```

Options (environment): `ENTITY`, `ENTITY_DETAILS` (text that tells research which entity you mean, so similar names are excluded), `RESEARCH_MODE=fast|balanced`, `FILING_URL`, `TARIFF_URL`, `DEEP_REVIEW=0` to skip the deep review. The 12 built-in checks assume the default entity and documents.

One run is 420 credits with fast research (one research call at 250, three `/extract/json` at 50, two `/extract/markdown` at 10) at the [pricing page](https://docs.tabstack.ai/pricing) rates. Output: `results/brief-<date>-<mode>.md` and `results/run-<date>-<mode>.json`. The exit code is 2 if any check fails and 1 on an error.

## Expected output

From a live run of `npm start`:

```text
Screening "Wells Fargo & Company" with /research (fast), and reading 2 PDFs with /extract/json
  research iteration 1/1
Brief: results/brief-2026-12-29-fast.md
Record: results/run-2026-12-29-fast.json
Credits: 420  Wall: 25.6 s
All checks passed
```

From the brief ([sample-output/brief-fast.md](sample-output/brief-fast.md), trace ids removed):

```markdown
| Field | Extracted |
|---|---|
| Respondent | WELLS FARGO BANK, N.A. |
| Issuing agency | CONSUMER FINANCIAL PROTECTION BUREAU |
| Proceeding number | 2022-CFPB-0011 |
| Order date | December 20, 2022 |
| Civil money penalty | $1,700,000,000 (in PDF text: yes) |

| Document | Origin status | Cache | Tabstack checksum | Our download | Match |
|---|---|---|---|---|---|
| Filing | 200 | bypass | `sha256:c95913e57520d0c9…` | 993578 bytes, `sha256:c95913e57520d0c9…` | yes |
| Tariff | 200 | bypass | `sha256:0a1f92f81842c93b…` | 243479 bytes, `sha256:0a1f92f81842c93b…` | yes |

9 of 10 cited sources are on official domains.
```

## What this does and does not cover

- It covers a cited screening paragraph, structured reads of PDFs by URL, and a byte-level check of what was read. The brief is research input for an investigator, not a risk score or a decision.
- Fast research returns no relevance or reliability score per page, so those columns in the source table stay empty. The script marks official domains (`.gov`, regulators, courts) with its own list.
- A report can contain a citation marker that matches no cited page (an earlier test run had `[r9xOP]`). The brief then lists those markers under the source table, so the statements they support can be treated as unsourced.
- Research findings can differ between runs of the same query. Dates and amounts in the findings paragraph should be confirmed against the cited pages before they go into a file.
- Sanctions list screening, entity resolution across name variants and ongoing monitoring stay in your stack. Signed-in databases (court dockets behind a login, paid news archives) are out of reach.
- `nocache: true` on every call keeps reads fresh and separate from the shared content cache.

## Docs

- [Research guide](https://docs.tabstack.ai/guides/research)
- [Extract JSON](https://docs.tabstack.ai/guides/how-to-extract-json)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Claim verification example](https://docs.tabstack.ai/examples/claim-verification)
- [Data handling](https://docs.tabstack.ai/trust/data-handling)
