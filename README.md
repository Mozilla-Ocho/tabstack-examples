# Tabstack examples

Ten runnable examples for [Tabstack](https://tabstack.ai), the managed web API that returns a cited answer, clean text, matching JSON, or a completed browser task from the live web. Each folder builds one job end to end, with its own README, code, and output from a live run.

[Docs](https://docs.tabstack.ai) · [Use cases](https://docs.tabstack.ai/use-cases/company-research) · [Pricing](https://docs.tabstack.ai/pricing) · [Report a problem](https://github.com/Mozilla-Ocho/tabstack-feedback/issues) · [MIT license](LICENSE)

Never trained on. Private by default. Built by Mozilla.

## Examples

Credits are for one run of the example's default command, at the [pricing page](https://docs.tabstack.ai/pricing) rates, from a live run. Every account starts with 10,000 free credits.

| Example | Job | Endpoints | Language | Credits per run | Docs page |
|---|---|---|---|---|---|
| [research-tool-for-local-models](research-tool-for-local-models) | Give a model on Ollama a web research tool and a page reader, plus an Open WebUI adapter | `/research`, `/extract/markdown` | TypeScript | 790 | [Ground your model](https://docs.tabstack.ai/getting-started/ground-your-model) |
| [company-research-to-crm](company-research-to-crm) | Turn a company domain into a CRM record where every fact has a source URL | `/extract/json`, `/research` | TypeScript | 900 (3 domains) | [Company research](https://docs.tabstack.ai/use-cases/company-research) |
| [help-center-import](help-center-import) | Import a help center and a PDF as markdown chunks with source URLs for a support bot | `/extract/markdown` | TypeScript | 400 | [Help center import](https://docs.tabstack.ai/use-cases/help-center-import) |
| [due-diligence-brief](due-diligence-brief) | Screen a company for enforcement history and read filing and tariff PDFs into fields, with a byte-level provenance check | `/research`, `/extract/json`, `/extract/markdown` | TypeScript | 420 | [Due diligence](https://docs.tabstack.ai/use-cases/due-diligence) |
| [page-change-monitor](page-change-monitor) | Diff a list of pages between runs and write a JSON change feed | `/extract/markdown`, `/extract/json` | TypeScript | 480 first run, 180 later run (8 pages) | [Page monitor](https://docs.tabstack.ai/use-cases/page-monitor) |
| [cited-answer-box](cited-answer-box) | A search box on a web page that answers with numbered citations, relayed over server-sent events | `/research` | JavaScript | 250 per question | [Answer box](https://docs.tabstack.ai/use-cases/answer-box) |
| [analyst-research-brief](analyst-research-brief) | An analyst brief whose figures are checked against the pages they cite | `/research`, `/extract/json`, `/extract/markdown` | TypeScript | 660 | [Analyst brief](https://docs.tabstack.ai/use-cases/analyst-brief) |
| [coding-agent-docs-lookup](coding-agent-docs-lookup) | Docs lookup and page reader tools for a coding agent | `/research`, `/extract/markdown` | TypeScript | 250 per lookup | [Agent docs lookup](https://docs.tabstack.ai/use-cases/agent-docs-lookup) |
| [research-to-structured-content](research-to-structured-content) | A cited content outline from a topic and a content brief from a page, both as JSON | `/research`, `/generate/json`, `/extract/markdown` | TypeScript | 730 | [Grounded content](https://docs.tabstack.ai/use-cases/grounded-content) |
| [browser-task-no-login](browser-task-no-login) | Multi-step browser tasks with interactive mode, and a one-call fare lookup | `/automate`, `/extract/json` | TypeScript | 1,250 to 1,650 in four runs, 3,350 in one | [Browser tasks](https://docs.tabstack.ai/use-cases/browser-tasks) |

## First run

You need Node.js 20.11 or later and a Tabstack API key. Create a key in the [Tabstack console](https://console.tabstack.ai).

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/coding-agent-docs-lookup
npm install
export TABSTACK_API_KEY=your-key
npm run lookup -- "Is datetime.datetime.utcnow() deprecated?"
```

This makes one fast `/research` call (250 credits) and prints a cited answer in about 10 seconds. From a live run, trimmed with `...`:

```text
VERDICT: yes
`datetime.datetime.utcnow()` is officially deprecated in Python, having been marked as such since version **3.12** [1][2][3][4]. ...
Sources:
[1] datetime — Basic date and time types — Python 3.15.3 documentation - https://docs.python.org/3/library/datetime.html?highlight=strftime
...
[5] Deprecations — Python 3.15.1 documentation - https://docs.python.org/deprecations
verdict: yes  first event 0.3s  complete 8.5s  actions 1
```

## Choose an example

- **Your model needs current web information in a chat or agent loop:** [research-tool-for-local-models](research-tool-for-local-models), or [coding-agent-docs-lookup](coding-agent-docs-lookup) for library and API docs.
- **You need records with a source URL on every fact:** [company-research-to-crm](company-research-to-crm) for companies, [due-diligence-brief](due-diligence-brief) for enforcement history and PDF filings.
- **You need pages as text for a knowledge base or RAG:** [help-center-import](help-center-import).
- **You need to know when pages change:** [page-change-monitor](page-change-monitor).
- **You need a cited answer in your own product UI:** [cited-answer-box](cited-answer-box).
- **You need a report with figures you can check:** [analyst-research-brief](analyst-research-brief), or [research-to-structured-content](research-to-structured-content) for content outlines and briefs as JSON.
- **You need a browser to click and fill forms:** [browser-task-no-login](browser-task-no-login). Hosted `/automate` has no sign-in, so for tasks behind a login run [Pilo](https://github.com/mozilla/pilo) locally or on your own infrastructure ([Pilo guide](https://docs.tabstack.ai/guides/pilo)).

## What every example shares

- **Setup is the same.** `cd` into the folder, `npm install`, set `TABSTACK_API_KEY`, then run the command its README names. The examples use the [TypeScript SDK](https://docs.tabstack.ai/sdks/typescript) (`@tabstack/sdk`), which reads the key from `TABSTACK_API_KEY`.
- **Output stays local.** Each example writes to its own `out/`, `runs/`, `results/` or `state/` folder. Those folders are gitignored. `sample-output/` in each folder holds output from a live run.
- **Every run spends credits.** Each README lists the calls one run makes and what they cost. Outputs from `/research` and `/extract/json` can differ between two runs of the same input, so your numbers can differ from the samples.
- **Models run locally.** The two examples with an agent loop use [Ollama](https://ollama.com) with `qwen3:8b`.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `TabstackError: The TABSTACK_API_KEY environment variable is missing or empty` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key` in the same terminal, then run again |
| `401 Unauthorized - Invalid token` | The key is wrong, revoked, or has extra characters | Copy the key again from the [console](https://console.tabstack.ai) |
| `npm warn EBADENGINE Unsupported engine` during `npm install` | Node.js is older than the example needs | Install Node.js 20.11 or later; check with `node -v` |

Each example README lists the errors that example can hit. The full list of API errors is in the [error reference](https://docs.tabstack.ai/production/error-reference).

## Docs

- [Quickstart](https://docs.tabstack.ai/getting-started/quick-start)
- [Choose an endpoint](https://docs.tabstack.ai/concepts/choose-an-endpoint)
- [TypeScript SDK](https://docs.tabstack.ai/sdks/typescript)
- [Pricing](https://docs.tabstack.ai/pricing)
- [Error reference](https://docs.tabstack.ai/production/error-reference)
- [Docs for coding agents](https://docs.tabstack.ai/reference/docs-for-agents)

## Feedback and contributing

Found a problem in an example, the API, the SDKs or the docs? [Open an issue in tabstack-feedback](https://github.com/Mozilla-Ocho/tabstack-feedback/issues). Pull requests that fix an example are welcome: keep each change to one example, run it live, and update its expected output and credit count from that run. Never commit an API key.

Coding agents: read [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
