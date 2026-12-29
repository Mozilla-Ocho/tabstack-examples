# Due diligence brief with cited sources

Screen a company for adverse media and enforcement history, then read an enforcement filing PDF and a utility tariff PDF into structured fields. The script writes a markdown brief for an investigator: a cited findings paragraph, a source table that marks official domains, the extracted filing and tariff fields, and a provenance table that checks the bytes Tabstack read against a copy the script downloads itself. Built for compliance, KYB and investigations teams that need every statement traced to a document.

The defaults screen Wells Fargo & Company, read the CFPB's 2022 consent order PDF, and read a New Mexico utility rate schedule PDF.

Docs page: [Run a due diligence check on a company](https://docs.tabstack.ai/use-cases/due-diligence)

## When to use this

Tabstack's `/research` returns a cited screening report, and `/extract/json` reads a PDF by URL into the fields you define. With `.withResponse()`, each read carries `X-Tabstack-*` provenance headers, including a checksum the script compares with its own SHA-256 of the same file. The brief is research input for an investigator, not a risk score or a decision.

It does not cover sanctions list screening, entity resolution across name variants, ongoing monitoring, or databases behind a login (court dockets, paid news archives). Use a sanctions data provider and your case system for those. Research findings and extracted fields can differ between runs, so confirm dates, amounts and identifiers against the cited documents before they go into a file.

## Prerequisites

- Node.js 20 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/due-diligence-brief
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start
```

Output: `results/brief-<date>-<mode>.md` (the brief), `results/run-<date>-<mode>.json` (every call, header and check), and `results/filing-<date>.md` and `results/tariff-<date>.md` (the PDF text Tabstack returned). The exit code is 2 if any of the 12 built-in checks fails and 1 on an error.

## Expected output

`npm start`, from a live run:

```text
Screening "Wells Fargo & Company" with /research (fast), and reading 2 PDFs with /extract/json
  research iteration 1/1
Brief: results/brief-2026-12-29-fast.md
Record: results/run-2026-12-29-fast.json
Credits: 420  Wall: 51.5 s
All checks passed
```

From a brief ([sample-output/brief-fast.md](sample-output/brief-fast.md), trace ids removed):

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

In the live run above, 7 of 10 cited sources were on official domains, and the proceeding number came back as `2022-CFPB-001` (the PDF says `2022-CFPB-0011`). That is why the brief keeps the PDF text next to the extracted fields.

## Python

`python/screen.py` is the screen script from the docs page in Python: a cited adverse-media screen, the enforcement order PDF read into fields, the penalty checked against the PDF text, and Tabstack's checksum compared with the script's own download. The code is explained on [Run a due diligence check on a company](https://docs.tabstack.ai/use-cases/due-diligence).

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/due-diligence-brief
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/screen.py
```

A live run cost 310 credits. The tariff PDF, the markdown brief and the 12 checks are TypeScript only.

## Cost per run

| Call | Count | Credits |
|---|---|---|
| `/research`, fast mode | 1 action | 250 |
| `/extract/json` (filing, tariff, deep review) | 3 | 150 |
| `/extract/markdown` (text check on each PDF) | 2 | 20 |
| **Total** | | **420** |

At the [pricing page](https://docs.tabstack.ai/pricing) rates. `RESEARCH_MODE=balanced` bills 350 per research action and runs more than one action. `DEEP_REVIEW=0` saves 50.

## How it works

1. **Screen.** `client.agent.research({ query, mode: "fast", nocache: true })` returns a report on enforcement actions, penalties and litigation. Its `[n]` markers map to `citedPages[n-1]`. The script marks official domains (`.gov`, regulators, courts) with its own list.
2. **Read the filing.** `client.extract.json({ url, json_schema, nocache: true }).withResponse()` returns respondent, agency, proceeding number, order date, penalty, laws violated and products affected.
3. **Read the tariff.** The same call with a rate-row schema returns every charge row with program, season, period, amount and unit.
4. **Check the text.** `client.extract.markdown({ url, nocache: true }).withResponse()` on each PDF confirms each extracted amount appears in the document.
5. **Check the bytes.** The script downloads each PDF and compares its SHA-256 with `X-Tabstack-Checksum`.
6. **Deep review.** `client.extract.json` on the first official source the research cited returns the enforcement actions that page lists.

`nocache: true` on every call keeps reads fresh and out of the shared content cache. Code: [src/run.ts](src/run.ts).

## Change it for your data

| Variable | Default | What it sets |
|---|---|---|
| `ENTITY` | `Wells Fargo & Company` | The company to screen |
| `ENTITY_DETAILS` | Details for the default | Text that tells research which entity you mean, so similar names are excluded |
| `RESEARCH_MODE` | `fast` | `fast` or `balanced` |
| `FILING_URL` | The CFPB consent order PDF | A filing to read into fields |
| `TARIFF_URL` | A PNM rate schedule PDF | A rate document to read into rows |
| `DEEP_REVIEW` | on | `0` skips the deep review |

The 12 built-in checks assume the default entity and documents; edit them in `src/run.ts` with the schemas when you change the documents.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `TABSTACK_API_KEY is not set. Export it, then run again.` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `Error: 401 Unauthorized - Invalid token` | The key is wrong or revoked | Copy the key again from the console |
| `Checks failed: ...` and exit code 2 | A check that assumes the default entity or documents failed | Expected after you change `ENTITY` or the URLs; update the checks |
| Markers listed under the source table | The report has a citation marker that matches no cited page | Treat the statements those markers support as unsourced |
| `deep review failed on <url>` | The first official source could not be read into the schema | The rest of the brief is written; read that page yourself or set `DEEP_REVIEW=0` |

## Docs

- [Run a due diligence check on a company](https://docs.tabstack.ai/use-cases/due-diligence)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Extract JSON](https://docs.tabstack.ai/guides/extract-json)
- [Provenance headers](https://docs.tabstack.ai/guides/provenance)
- [Data handling](https://docs.tabstack.ai/trust/data-handling)
