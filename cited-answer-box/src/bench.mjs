// Runs the questions in questions.mjs through the answer box server, the way the browser does
// (GET /api/ask, read the SSE relay), one at a time, and writes results/bench.{json,md}.
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import questions from './questions.mjs'

const PORT = 3106
const base = `http://localhost:${PORT}`
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise((ok, fail) => {
  const timer = setTimeout(() => fail(new Error('server did not start within 10 s')), 10_000)
  server.stdout.once('data', () => { clearTimeout(timer); ok() })
  server.once('exit', (code) => { clearTimeout(timer); fail(new Error(`server exited with code ${code} (is port ${PORT} in use?)`)) })
})

async function viaBox(q) {
  const t0 = performance.now(), ms = () => Math.round(performance.now() - t0)
  const res = await fetch(`${base}/api/ask?q=${encodeURIComponent(q)}`)
  const out = { boxFirstEventMs: null, progress: [] }
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true })
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i + 2)
      const event = raw.match(/^event: (.*)$/m)?.[1], data = JSON.parse(raw.match(/^data: (.*)$/m)?.[1] ?? 'null')
      out.boxFirstEventMs ??= ms()
      if (event === 'progress') out.progress.push(`${data.t} ${data.event}`)
      if (event === 'answer') Object.assign(out, data, { boxAnswerMs: ms() })
      if (event === 'failed') Object.assign(out, { failed: data.message, traceId: data.traceId, boxAnswerMs: ms() })
    }
  }
  return out
}

const rows = []
for (const [i, { kind, q }] of questions.entries()) {
  const r = await viaBox(q)
  rows.push({ i: i + 1, kind, ...r })
  const s = r.failed ? `FAILED ${r.failed}` : `${r.timing.firstEventMs}ms first event, ${r.timing.answerMs}ms answer, ${r.cited.length} cited, ${r.markers.unresolved.length} unresolved, ${r.actions} action`
  console.log(`${String(i + 1).padStart(2)} [${kind}] ${s}  ${q}`)
}
server.kill()

mkdirSync('results', { recursive: true })
writeFileSync('results/bench.json', JSON.stringify({ ranAt: new Date().toISOString(), mode: 'fast', rows }, null, 2))

const ok = rows.filter((r) => !r.failed)
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null }
const sec = (x) => (x / 1000).toFixed(1)
const lines = [
  `# Bench: ${rows.length} questions through the answer box`,
  ``,
  `Ran ${new Date().toISOString()}, \`mode: 'fast'\`, one at a time, production API. Times are measured at the answer box server: first event = \`task:trace_context\`; answer = \`complete\` (the whole report arrives in that one event).`,
  ``,
  `| # | Kind | Question | First event (s) | Searched (s) | Answer (s) | Cited pages | Markers | Unresolved | Actions | Trace |`,
  `|---|---|---|---|---|---|---|---|---|---|---|`,
  ...rows.map((r) => r.failed
    ? `| ${r.i} | ${r.kind} | ${r.query ?? questions[r.i - 1].q} | | | failed: ${r.failed} | | | | | ${r.traceId ?? ''} |`
    : `| ${r.i} | ${r.kind} | ${r.query} | ${sec(r.timing.firstEventMs)} | ${sec(r.timing.searchedMs)} | ${sec(r.timing.answerMs)} | ${r.cited.length} | ${r.markers.total} | ${r.markers.unresolved.length ? r.markers.unresolved.join(', ') : 0} | ${r.actions} | \`${r.traceId}\` |`),
  ``,
  `Completed ${ok.length}/${rows.length}. Median first event ${sec(med(ok.map((r) => r.timing.firstEventMs)))} s, median answer ${sec(med(ok.map((r) => r.timing.answerMs)))} s (min ${sec(Math.min(...ok.map((r) => r.timing.answerMs)))}, max ${sec(Math.max(...ok.map((r) => r.timing.answerMs)))}). Median cited pages ${med(ok.map((r) => r.cited.length))}. Actions billed ${ok.reduce((a, r) => a + (r.actions ?? 0), 0)}.`,
]
writeFileSync('results/bench.md', lines.join('\n') + '\n')
console.log(lines.at(-1))
