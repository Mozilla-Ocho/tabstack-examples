# Tabstack examples

Runnable examples for [Tabstack](https://tabstack.ai), the web API that lets a model research live sources, extract the data it needs, and automate web tasks. Each folder is one job, with its own README, code, and sample output from a live run.

Never trained on. Private by default. Built by Mozilla.

## Examples

| Example | What it does | Endpoints | Extra prerequisites |
|---|---|---|---|
| [research-tool-for-local-models](research-tool-for-local-models) | Gives a model on Ollama a web research tool and a page reader, plus an Open WebUI adapter | `/research`, `/extract/markdown` | Ollama; Docker for the benchmark |
| [company-research-to-crm](company-research-to-crm) | Turns a company domain into a CRM record where every fact has a source URL | `/research`, `/extract/json` | |
| [help-center-import](help-center-import) | Imports a help center and a PDF as markdown chunks with source URLs, for a support bot | `/extract/markdown` | |
| [due-diligence-brief](due-diligence-brief) | Screens a company for enforcement history and reads filing and tariff PDFs into fields, with a byte-level provenance check | `/research`, `/extract/json`, `/extract/markdown` | |
| [page-change-monitor](page-change-monitor) | Diffs a list of pages between runs and writes a JSON change feed | `/extract/json`, `/extract/markdown` | |
| [cited-answer-box](cited-answer-box) | A web page answer box with numbered citations, relayed over server-sent events | `/research` | |
| [analyst-research-brief](analyst-research-brief) | An analyst brief whose figures are checked against the pages they cite | `/research`, `/extract/json`, `/extract/markdown` | |
| [coding-agent-docs-lookup](coding-agent-docs-lookup) | Docs lookup and page reader tools for a coding agent | `/research`, `/extract/markdown` | Ollama for the agent loop |
| [research-to-structured-content](research-to-structured-content) | A cited content outline from a topic, and a content brief from a page, both as JSON | `/research`, `/generate/json`, `/extract/markdown` | |
| [browser-task-no-login](browser-task-no-login) | Multi-step browser tasks with interactive mode, and a one-call fare lookup | `/automate`, `/extract/json` | |

## Run an example

You need Node.js 20 or later and a Tabstack API key. Get a key in the [Tabstack console](https://console.tabstack.ai), then:

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/company-research-to-crm
npm install
export TABSTACK_API_KEY=your-key
npm start
```

Every example reads the key from `TABSTACK_API_KEY` and uses the [TypeScript SDK](https://docs.tabstack.ai/sdks/typescript/quickstart) (`@tabstack/sdk`). Each README lists the calls it makes and what one run costs in credits at the [pricing page](https://docs.tabstack.ai/pricing) rates.

## Docs

- [Quickstart](https://docs.tabstack.ai/getting-started/quick-start)
- [Research guide](https://docs.tabstack.ai/guides/research)
- [Extract JSON](https://docs.tabstack.ai/guides/how-to-extract-json)
- [Automate guide](https://docs.tabstack.ai/guides/how-to-use-automate-endpoint)
- [Error reference](https://docs.tabstack.ai/production/error-reference)

## License

[MIT](LICENSE)
