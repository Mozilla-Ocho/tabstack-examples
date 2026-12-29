// Answer box server: serves public/index.html and relays /research to the browser over SSE.
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { ask } from './answer.mjs'

const PORT = Number(process.env.PORT ?? 3006)
const page = new URL('../public/index.html', import.meta.url)

const server = http.createServer(async (req, res) => {
  // A fixed base: a malformed Host header must not throw.
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    return res.end(await readFile(page))
  }
  if (url.pathname !== '/api/ask') {
    res.writeHead(404).end('not found')
    return
  }
  const q = (url.searchParams.get('q') ?? '').trim()
  if (!q || q.length > 10_000) {
    res.writeHead(400).end('q must be 1 to 10,000 characters')
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  const gone = new AbortController()
  res.on('close', () => gone.abort(new Error('browser closed the stream')))
  try {
    const answer = await ask(q, {
      signal: gone.signal,
      // Forward progress only: the message the API writes for each phase.
      onEvent: (ev, t) => {
        if (ev.event === 'task:trace_context') send('trace', { traceId: ev.data.traceId, t })
        else if (ev.event !== 'complete' && ev.event !== 'error') send('progress', { event: ev.event, message: ev.data.message, t })
      },
    })
    send('answer', answer)
    console.log(`${new Date().toISOString()} ok ${answer.timing.answerMs}ms ${answer.cited.length} cited trace=${answer.traceId} q=${JSON.stringify(q)}`)
  } catch (err) {
    if (!gone.signal.aborted) send('failed', { message: err.message, traceId: err.traceId ?? null })
    console.error(`${new Date().toISOString()} failed ${err.message} trace=${err.traceId ?? '-'}`)
  } finally {
    res.end()
  }
})

server.listen(PORT, () => console.log(`answer box on http://localhost:${PORT}`))
