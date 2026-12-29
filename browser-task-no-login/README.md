# Browser tasks on sites with no login

Send multi-step tasks to a hosted browser agent in plain language: check flights, plan a train or BART trip, enter a game PIN, look up a parking citation. The agent clicks, fills and reads pages until it has the answer. Two tasks use interactive mode: the agent asks for values mid-task and the script answers them. When a request includes a field the script has no value for, such as a CAPTCHA, it cancels the request and the agent stops cleanly. A second script shows the one-call alternative for a page whose search state fits in the URL.

Every task is read-only or stops before anything irreversible. The interactive answers are dummy values that cannot match a real record.

## Tabstack calls

| Script | Call | What it does |
|---|---|---|
| Tasks | `client.agent.automate({ task, url, guardrails, maxIterations, interactive })` with `.withResponse()` | Streams events (`agent:action`, `interactive:form_data:request`, `complete` and others) until the task ends. `complete.data` has `success`, `finalAnswer`, `stats.actions` and, on a stop, `error`. |
| Tasks | `client.agent.automateInput(requestId, { fields: [{ ref, value }] })` or `{ cancelled: true }` | Answers a form request, or a form error that asks for the values again, while the task runs |
| Fares | `client.extract.json({ url, json_schema, effort: "max", nocache: true }).withResponse()` | Reads the three cheapest options from a search results URL in one call |

Code: [src/tasks.ts](src/tasks.ts) (the 5 tasks, guardrails and dummy answers), [src/run.ts](src/run.ts) (the stream loop and interactive answers), [src/fares.ts](src/fares.ts) (the one-call fare lookup).

## Prerequisites

- Node.js 20.11 or later
- A Tabstack API key in `TABSTACK_API_KEY`

## Run it

```bash
npm install
export TABSTACK_API_KEY=your-key
npm start                        # the 5 tasks, then the fare lookup
npm run tasks -- kahoot-pin      # one task
npm run tasks -- --repeat 2      # every task twice
npm run fares                    # only the fare lookup
```

`/automate` bills 100 credits per action and `/extract/json` 50 per call ([pricing page](https://docs.tabstack.ai/pricing)). The run below took 12 agent actions across the 5 tasks. Each task takes 20 to 100 seconds. Output: `runs/<stamp>/<task>-<n>.json` (every event), `runs/<stamp>/summary.json`, and `runs/<stamp>-fares/fares.json`.

## Expected output

From a live run of `npm start` ([sample-output/summary.json](sample-output/summary.json)):

| Task | Ended as expected | Seconds | Agent actions | Interactive requests |
|---|---|---|---|---|
| google-flights-deeplink | yes | 53.5 | 2 | 0 |
| caltrain-trip | yes | 50.9 | 2 | 0 |
| bart-planner-direct | yes | 100.6 | 5 | 0 |
| kahoot-pin | yes | 24.5 | 2 | 1 |
| sfmta-direct | yes (stopped at the CAPTCHA) | 19.8 | 1 | 1 |

The parking citation task, as the stream reports it ([sample-output/sfmta-direct.json](sample-output/sfmta-direct.json)):

```text
  [18.1s] form request "San Francisco Parking Citation Lookup": Citation Number (text, required); Enter Text (text, required)
  [18.1s] answered {"cancelled":true} -> {"status":"accepted"} (174 ms)
  [19.8s] action abort "User cancelled the data request for the citation number and CAPTCHA text. The lookup cannot be completed without this information."
```

The fare lookup in one `/extract/json` call ([sample-output/fares.json](sample-output/fares.json)), 27.5 s:

```json
{
  "date": "Tue, Jan 26",
  "route": "San Francisco to New York",
  "options": [
    { "carrier": "Delta", "depart": "7:00 AM", "arrive": "3:30 PM", "stops": "Nonstop", "price": "$119" },
    { "carrier": "JetBlue", "depart": "6:00 AM", "arrive": "2:23 PM", "stops": "Nonstop", "price": "$123" },
    { "carrier": "American", "depart": "7:15 AM", "arrive": "3:45 PM", "stops": "Nonstop", "price": "$123" }
  ]
}
```

## What this does and does not cover

- It covers multi-step tasks on sites that need no login, guardrails written into each task, and interactive mode for values the agent needs mid-task.
- `/automate` has no credential store or session management, so tasks that need a signed-in account are out of reach.
- The agent does not solve CAPTCHAs. With interactive mode on, it asks for the CAPTCHA text; cancelling the request ends the task with `success: false` and the reason in `finalAnswer`.
- An `interactive:form_data:error` event needs a reply too (new values or a cancel). Without one, the agent waits for input until the request times out.
- Some sites answer automated browsing with an error page from time to time. In one run, Google Flights showed "No results returned" to both the agent and `/extract/json`; a later run worked. `npm run fares` exits 1 when no fares come back.
- Some sites put the tool in a cross-origin iframe. Start the task on the tool's own URL, as the BART task does.
- When the search state fits in a URL, one `/extract/json` call on the results page returns the same answer as an `/automate` task, without clicking through forms.
- Tasks take tens of seconds and the agent's path can differ between runs. Run them in the background and read `complete` for the result.

## Docs

- [Automate guide](https://docs.tabstack.ai/guides/how-to-use-automate-endpoint)
- [Interactive mode](https://docs.tabstack.ai/guides/interactive-mode)
- [Automate event flow](https://docs.tabstack.ai/guides/automate-event-flow)
- [Automate event reference](https://docs.tabstack.ai/reference/automate-events)
- [Extract JSON](https://docs.tabstack.ai/guides/how-to-extract-json)
