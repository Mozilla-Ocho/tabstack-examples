# Browser tasks on sites with no login

Send multi-step tasks to a hosted browser agent in plain language: check flights, plan a train or BART trip, enter a game PIN, look up a parking citation. The agent clicks, fills and reads pages until it has the answer. Two tasks use interactive mode: the agent asks for values mid-task and the script answers them, or cancels the request when it has no value (a CAPTCHA, for example) so the agent stops cleanly. A second script shows the one-call alternative for a page whose search state fits in the URL. Built for developers whose agent or app needs a result from a site that has no API.

Every task is read-only or stops before anything irreversible. The interactive answers are dummy values that cannot match a real record.

Docs page: [Complete a browser task, or read the results page](https://docs.tabstack.ai/use-cases/browser-tasks)

## When to use this

Tabstack's `/automate` runs a browser agent on Tabstack's infrastructure and streams what it does, so your code sends a task and reads the `complete` event. Interactive mode lets the agent ask your code for values mid-task. When the search state fits in a URL, one `/extract/json` call on the results page returns the same answer for 50 credits, without clicking through forms.

Hosted `/automate` has no sign-in or credential store, so tasks that need a signed-in account are out of reach. For those, run [Pilo](https://github.com/mozilla/pilo), the open-source automation engine, locally or on your own infrastructure ([Pilo guide](https://docs.tabstack.ai/guides/pilo)). The agent does not solve CAPTCHAs. Tasks take tens of seconds to minutes, the agent's path can differ between runs, and so can the number of billed actions (see Cost per run).

## Prerequisites

- Node.js 20.11 or later
- A Tabstack API key ([console](https://console.tabstack.ai))

## Setup

```bash
git clone https://github.com/Mozilla-Ocho/tabstack-examples.git
cd tabstack-examples/browser-task-no-login
npm install
export TABSTACK_API_KEY=your-key
```

## Run

```bash
npm start                        # the 5 tasks, then the fare lookup
npm run tasks -- kahoot-pin      # one task
npm run tasks -- --repeat 2      # every task twice
npm run fares                    # only the fare lookup
```

Output: `runs/<stamp>/<task>-<n>.json` (every event), `runs/<stamp>/summary.json`, and `runs/<stamp>-fares/fares.json`. `npm run fares` exits 1 when no fares come back.

## Expected output

`npm start`, from a live run where every task ended as expected ([sample-output/summary.json](sample-output/summary.json)):

| Task | Ended as expected | Seconds | Agent actions | Interactive requests |
|---|---|---|---|---|
| google-flights-deeplink | yes | 53.5 | 2 | 0 |
| caltrain-trip | yes | 50.9 | 2 | 0 |
| bart-planner-direct | yes | 100.6 | 5 | 0 |
| kahoot-pin | yes | 24.5 | 2 | 1 |
| sfmta-direct | yes (stopped at the CAPTCHA) | 19.8 | 1 | 1 |

`npm start` in a fresh clone later the same day:

| Task | Ended as expected | Seconds | Agent actions | Error |
|---|---|---|---|---|
| google-flights-deeplink | no | 38.0 | 5 | `TASK_ABORTED` (the site showed "No results returned") |
| caltrain-trip | no | 382.2 | 19 | `MAX_ITERATIONS` |
| bart-planner-direct | yes | 100.8 | 6 | |
| kahoot-pin | yes | 24.8 | 2 | |
| sfmta-direct | yes (stopped at the CAPTCHA) | 19.2 | 1 | `TASK_ABORTED` |

```text
3/5 tasks ended as expected. Run folder: runs/2026-12-29T21-20-35
```

The parking citation task in that run, as the stream reports it:

```text
  [15.2s] navigated https://wmq.etimspayments.com/pbw/include/sanfrancisco/input.jsp
  [17.4s] form request "San Francisco Parking Citation Lookup": Citation Number (text, required); Enter Text (CAPTCHA) (text, required)
  [17.4s] answered {"cancelled":true} -> {"status":"accepted"} (196 ms)
  [19.1s] action abort "The lookup needs a CAPTCHA, and the user cancelled the request for the CAPTCHA text. Task aborted."
```

The fare lookup in one `/extract/json` call, in the same run (24.5 s), about nine minutes after the `/automate` flights task saw no results:

```json
{
  "date": "Tue, Jan 26",
  "options": [
    { "arrive": "2:23 PM", "carrier": "JetBlue", "depart": "6:00 AM", "price": "$119", "stops": "Nonstop" },
    { "arrive": "3:30 PM", "carrier": "Delta", "depart": "7:00 AM", "price": "$119", "stops": "Nonstop" },
    { "arrive": "3:45 PM", "carrier": "American", "depart": "7:15 AM", "price": "$119", "stops": "Nonstop" }
  ],
  "route": "San Francisco to New York"
}
```

## Python

`python/` holds the two files from the docs page in Python. The code is explained on [Complete a browser task, or read the results page](https://docs.tabstack.ai/use-cases/browser-tasks).

- `fares.py`: one `extract.json` call at `effort: "max"` on a Google Flights results URL, returning the three cheapest fares. It exits 1 when no fares come back.
- `task.py`: an interactive `/automate` task that answers form requests from a fixed list and cancels when a required value is missing.

It needs Python 3.9 or later and the Tabstack Python SDK:

```bash
cd tabstack-examples/browser-task-no-login
pip install tabstack
export TABSTACK_API_KEY=your-key
python python/fares.py
python python/task.py
```

In live runs `fares.py` cost 50 credits and `task.py` 200 to 300 (100 per action).

## Cost per run

| Call | Rate | In live runs of `npm start` |
|---|---|---|
| `/automate` | 100 credits per agent action | 12 to 16 actions in four runs; 33 in the fresh-clone run above |
| `/extract/json` (fare lookup) | 50 credits per call | 1 call |

One `npm start` cost 1,250 to 1,650 credits in four runs and 3,350 in the fifth, at the [pricing page](https://docs.tabstack.ai/pricing) rates. Each task's `maxIterations` in `src/tasks.ts` caps its actions, so it also caps its cost.

## How it works

1. `client.agent.automate({ task, url, guardrails, maxIterations, interactive }).withResponse()` starts each task and streams events (`agent:action`, `interactive:form_data:request`, `complete` and others) until it ends. `complete.data` has `success`, `finalAnswer`, `stats.actions` and, on a stop, `error`.
2. On `interactive:form_data:request`, or on `interactive:form_data:error` that asks for values again, the script calls `client.agent.automateInput(requestId, { fields: [{ ref, value }] })` with a dummy value, or `{ cancelled: true }` when it has none.
3. `client.extract.json({ url, json_schema, effort: "max", nocache: true }).withResponse()` reads the three cheapest options from a Google Flights results URL in one call.

Code: [src/tasks.ts](src/tasks.ts) (the 5 tasks, guardrails, limits and dummy answers), [src/run.ts](src/run.ts) (the stream loop and interactive answers), [src/fares.ts](src/fares.ts) (the one-call fare lookup).

## Change it for your data

- **Tasks:** edit `src/tasks.ts`. Each task has an `id`, a start `url`, the `task` text, `guardrails`, `maxIterations`, and for interactive tasks the values to answer with.
- **Start URL:** start on the tool's own page. Some sites put the tool in a cross-origin iframe, so the BART task starts on `planner.bart.gov`, not `bart.gov/planner`.
- **Budget:** lower `maxIterations` to cap credits per task.
- **One-call reads:** when the result page's state fits in a URL, edit the URL and schema in `src/fares.ts` instead of writing a task.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `TabstackError: The TABSTACK_API_KEY environment variable is missing or empty` | The key is not set in this shell | `export TABSTACK_API_KEY=your-key`, then run again |
| `HTTP/SDK error: 401 Error: 401 Unauthorized - Invalid token` | The key is wrong or revoked | Copy the key again from the console |
| `No task matches <id>. Tasks: google-flights-deeplink, caltrain-trip, bart-planner-direct, kahoot-pin, sfmta-direct` | The task id after `--` is not in `src/tasks.ts` | Use one of the listed ids |
| `error: 'MAX_ITERATIONS'`, `finalAnswer: "Maximum iterations reached without completing the task."` | The agent used every iteration without an answer | Rerun, make the task more specific, or start on a URL closer to the answer |
| `TASK_ABORTED` with "No results returned" in the answer | The site served an error page to automated browsing | Rerun later; a later run worked in testing |
| The task waits until it times out after an `interactive:form_data:error` event | The error event needs a reply too | Answer it with new values or `{ cancelled: true }`, as `src/run.ts` does |

## Docs

- [Complete a browser task, or read the results page](https://docs.tabstack.ai/use-cases/browser-tasks)
- [Automate guide](https://docs.tabstack.ai/guides/automate)
- [Interactive mode](https://docs.tabstack.ai/guides/interactive-mode)
- [Automate event flow](https://docs.tabstack.ai/guides/automate-event-flow)
- [Automate event reference](https://docs.tabstack.ai/reference/automate-events)
- [Pilo, self-hosted automation](https://docs.tabstack.ai/guides/pilo)
