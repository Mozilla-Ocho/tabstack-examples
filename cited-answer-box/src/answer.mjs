// The one function the answer box needs: a question in, a cited answer out,
// with every stream event passed to onEvent as it arrives and the timings recorded.
import Tabstack from '@tabstack/sdk'

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.')
  process.exit(1)
}

const client = new Tabstack() // reads TABSTACK_API_KEY

// Fail a stream that goes quiet this long. The writing phase is silent for
// 5 to 15 s in fast mode, so this is well above that (docs: "watch for stream
// silence instead" of a total timeout).
const SILENCE_MS = 90_000

export async function ask(query, { mode = 'fast', nocache = false, onEvent = () => {}, signal } = {}) {
  const t0 = performance.now()
  const ms = () => Math.round(performance.now() - t0)
  const timing = {}
  const abort = new AbortController()
  signal?.addEventListener('abort', () => abort.abort(signal.reason))
  let silence
  const arm = () => {
    clearTimeout(silence)
    silence = setTimeout(() => abort.abort(new Error(`no event for ${SILENCE_MS / 1000}s`)), SILENCE_MS)
  }
  arm()
  try {
    const { data: stream, response } = await client.agent
      .research({ query, mode, nocache }, { signal: abort.signal })
      .withResponse()
    timing.openMs = ms()
    const traceId = response.headers.get('x-trace-id')
    for await (const event of stream) {
      arm()
      const t = ms()
      timing.firstEventMs ??= t
      if (event.event !== 'task:trace_context') timing.firstProgressMs ??= t
      if (event.event === 'searching:end') timing.searchedMs = t
      if (event.event === 'writing:start') timing.writingStartMs = t
      onEvent(event, t)
      if (event.event === 'error') {
        // The live payload carries message at the top level; the SDK type puts it under error.
        const msg = event.data.error?.message ?? event.data.message ?? 'unknown error'
        throw Object.assign(new Error(`research failed during ${event.data.activity ?? 'unknown phase'}: ${msg}`), { traceId, timing })
      }
      if (event.event === 'complete') {
        timing.answerMs = t
        const { report, metadata, usage } = event.data
        const cited = (metadata.citedPages ?? []).map((p, i) => ({ n: i + 1, url: p.url, title: p.title ?? '(untitled)' }))
        return { query, traceId, timing, report, cited, actions: usage?.actions ?? null, mode: metadata.mode,
          executedQueries: metadata.executedQueries, totalPagesAnalyzed: metadata.totalPagesAnalyzed, markers: markers(report, cited) }
      }
    }
    throw Object.assign(new Error('stream ended without a complete event'), { traceId, timing })
  } finally {
    clearTimeout(silence)
  }
}

// Every [x] marker in the report, resolved against citedPages ([n] -> citedPages[n-1]),
// skipping markdown links ([text](url)). Same rule as docs guides/research "Inline citation markers".
export function markers(report, cited) {
  const found = [...report.matchAll(/\[([^\[\]]+)\](?!\()/g)].map(([, m]) => m)
  const resolved = found.filter((m) => /^\d+$/.test(m) && cited[Number(m) - 1])
  const unresolved = found.filter((m) => !resolved.includes(m))
  const usedNums = new Set(resolved.map(Number))
  return { total: found.length, resolved: resolved.length, unresolved, uncitedPages: cited.filter((p) => !usedNums.has(p.n)).map((p) => p.n) }
}
