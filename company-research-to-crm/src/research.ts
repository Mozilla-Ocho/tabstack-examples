// Step 2: /research (fast) for size, funding and news. The query asks for
// labeled lines so the report parses into fields; each field's sources are
// the citedPages its [n] markers point to ([n] -> citedPages[n-1]).
import Tabstack from '@tabstack/sdk'

export function researchQuery(domain: string) {
  return `Research the company whose website is ${domain} (only this company, not others with a similar name). Answer with exactly these labeled lines, each followed by its citation markers, and write "unknown" when no source states it:
Ownership: <private | public (exchange: ticker) | acquired (by whom, YYYY-MM-DD)>
Employees: <number or range>
Total funding: <amount in USD, or "n/a" for a public company>
Last round: <stage> | <amount in USD> | <date YYYY-MM-DD> | <lead investors, comma separated>
News 1: <date YYYY-MM-DD> | <headline>
News 2: <date YYYY-MM-DD> | <headline>
News 3: <date YYYY-MM-DD> | <headline>
News items must be about this company and from the last 6 months.`
}

export interface CitedPage { n: number; title: string | null; url: string }
export interface ParsedLine { label: string; text: string; sources: string[]; unresolved: string[] }

export interface ResearchResult {
  report: string
  cited: CitedPage[]
  lines: Record<string, ParsedLine>
  actions: number | null
  traceId: string | null
  ms: number
  msFirstEvent: number | null
  error: string | null
}

export function parseReport(report: string, cited: CitedPage[]): Record<string, ParsedLine> {
  const out: Record<string, ParsedLine> = {}
  for (const raw of report.split('\n')) {
    const line = raw.replace(/\*\*/g, '').replace(/^[-*]\s+/, '').trim()
    const m = line.match(/^(Ownership|Employees|Total funding|Last round|News \d):\s*(.*)$/i)
    if (!m) continue
    const label = m[1].toLowerCase().replace(/\s+/g, '_')
    const body = m[2]
    const markers = [...body.matchAll(/\[([^\]]+)\]/g)].map(x => x[1])
    const sources: string[] = []
    const unresolved: string[] = []
    for (const mk of markers) {
      for (const part of mk.split(/\s*,\s*/)) {
        const n = Number(part)
        const page = Number.isInteger(n) ? cited[n - 1] : undefined
        if (page) { if (!sources.includes(page.url)) sources.push(page.url) } else unresolved.push(part)
      }
    }
    const text = body.replace(/\[[^\]]+\]/g, '').trim()
    out[label] = { label, text, sources, unresolved }
  }
  return out
}

// /research has no output schema. When the report ignores the labeled-line
// format (it happens occasionally), retry once and add the actions of both calls.
export async function research(client: Tabstack, domain: string): Promise<ResearchResult & { attempts: number }> {
  const first = await researchOnce(client, domain)
  if (first.error || Object.keys(first.lines).length >= 3) return { ...first, attempts: 1 }
  const second = await researchOnce(client, domain)
  const actions = (first.actions ?? 0) + (second.actions ?? 0)
  const best = !second.error && Object.keys(second.lines).length >= Object.keys(first.lines).length ? second : first
  return { ...best, actions, ms: first.ms + second.ms, attempts: 2 }
}

async function researchOnce(client: Tabstack, domain: string): Promise<ResearchResult> {
  const t0 = Date.now()
  let traceId: string | null = null
  let msFirstEvent: number | null = null
  try {
    const stream = await client.agent.research({ query: researchQuery(domain), mode: 'fast' })
    for await (const event of stream) {
      if (msFirstEvent === null) msFirstEvent = Date.now() - t0
      if (event.event === 'task:trace_context') traceId = (event.data as { traceId?: string }).traceId ?? null
      if (event.event === 'error') {
        // The live payload carries message at the top level; the SDK type puts it under error.
        const data = event.data as unknown as { error?: { message?: string }; message?: string }
        throw new Error(data.error?.message ?? data.message ?? 'research error event')
      }
      if (event.event === 'complete') {
        const cited = (event.data.metadata.citedPages ?? []).map((p, i) => ({ n: i + 1, title: p.title ?? null, url: p.url }))
        return {
          report: event.data.report,
          cited,
          lines: parseReport(event.data.report, cited),
          actions: event.data.usage?.actions ?? null,
          traceId, ms: Date.now() - t0, msFirstEvent, error: null,
        }
      }
    }
    throw new Error('stream ended without a complete event')
  } catch (err: any) {
    return { report: '', cited: [], lines: {}, actions: null, traceId, ms: Date.now() - t0, msFirstEvent, error: `${err?.status ? err.status + ' ' : ''}${err?.message ?? String(err)}` }
  }
}
