# AGENTS.md

Instructions for coding agents working in this repo. Human readers start at [README.md](README.md).

## What this repo is

Ten independent Node.js examples of Tabstack, a managed web API (`https://api.tabstack.ai/v1/`). Each top-level folder is its own npm package with its own `package.json`, `README.md`, `src/` and `sample-output/`. There is no root package and no shared code.

## Commands

Run every command from inside one example folder.

```bash
npm install
export TABSTACK_API_KEY=your-key   # the SDK reads this; never write it to a file
npm start                          # the default run; each README lists other scripts
npm run typecheck                  # where package.json defines it
```

Node.js 20.11 or later. `research-tool-for-local-models` and `coding-agent-docs-lookup` also use Ollama on `http://localhost:11434` with `qwen3:8b`.

## Cost

Every run calls the live API and spends credits. Credits per call: `/extract/markdown` 10, `/extract/json` 50, `/generate/json` 100, `/automate` 100 per action, `/research` fast 250 per action, balanced 350 per action. Each example README has a "Cost per run" table. Ask the user before running a benchmark script (`npm run bench`), which costs 380 to 5,000 credits.

## Rules

- Never commit, print or log an API key. `.env` files are gitignored; keep them that way.
- Output folders (`out/`, `runs/`, `results/`, `state/`) are gitignored. Copy a file into `sample-output/` only when a README cites it.
- Expected output and credit counts in a README come from a live run. If you change an example, run it and update both.
- Use the SDK as the examples do: `client.extract.json({ url, json_schema })`, `client.extract.markdown({ url })`, `client.generate.json({ url, json_schema, instructions })`, `client.agent.research({ query, mode })`, `client.agent.automate({ task, url })`. `/research` and `/automate` always stream events.
- Hosted `/automate` has no sign-in or credential store. For tasks behind a login, use Pilo (`https://github.com/mozilla/pilo`) locally or on the user's own infrastructure.

## Docs

- Use-case pages: `https://docs.tabstack.ai/use-cases/<slug>`; each example README links its page.
- Docs index for agents: `https://docs.tabstack.ai/reference/docs-for-agents`
- Errors: `https://docs.tabstack.ai/production/error-reference`
- Problems with the API, SDKs or docs: `https://github.com/Mozilla-Ocho/tabstack-feedback/issues`
