# Bench: 5 questions through the answer box

Ran 2026-12-29T20:38:03.068Z, `mode: 'fast'`, one at a time, production API. Times are measured at the answer box server: first event = `task:trace_context`; answer = `complete` (the whole report arrives in that one event).

| # | Kind | Question | First event (s) | Searched (s) | Answer (s) | Cited pages | Markers | Unresolved | Actions | Trace |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | news | What was agreed at the COP31 climate summit? | 0.3 | 2.0 | 9.6 | 6 | 19 | 0 | 1 | `<trace-id>` |
| 2 | news | 삼성전자의 최근 분기 실적 발표 내용은 무엇인가요? 한국어로 답해 주세요. | 0.2 | 1.8 | 10.5 | 4 | 26 | 0 | 1 | `<trace-id>` |
| 3 | how-to | How do I create a Python virtual environment with uv? | 0.2 | 2.0 | 6.5 | 6 | 14 | 0 | 1 | `<trace-id>` |
| 4 | comparison | Kindle Paperwhite or Kobo Clara BW: which is better for borrowing library e-books? | 0.2 | 1.8 | 7.0 | 7 | 16 | 0 | 1 | `<trace-id>` |
| 5 | local | What are the Musée d'Orsay opening hours and ticket prices? | 0.2 | 1.8 | 7.5 | 2 | 2 | 0 | 1 | `<trace-id>` |

Completed 5/5. Median first event 0.2 s, median answer 7.5 s (min 6.5, max 10.5). Median cited pages 6. Actions billed 5.
