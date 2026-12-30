// Company research into a CRM record. Usage: npm start [-- domain ...]
// With no arguments it reads domains.txt. Writes out/<domain>.json and out/run-summary.json.
import Tabstack from '@tabstack/sdk'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extractHomepage, type HomepageResult } from './homepage.js'
import { research, type ResearchResult, type ParsedLine } from './research.js'
import { validate, type CompanyRecord, type Fact, type NewsItem } from './record.js'

const CREDITS = { extractJson: 50, researchFastAction: 250 } // docs.tabstack.ai/pricing
const CONCURRENCY = 3

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.')
  process.exit(1)
}

const client = new Tabstack()
const isUnknown = (s: string | undefined | null) => !s || /^(unknown|n\/a|none|not (stated|available|found))\b/i.test(s.trim())

export function parseUsd(text: string): number | null {
  const m = text.replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)\s*(billion|million|thousand|[BMK])?\b/i)
  if (!m) return null
  const mult: Record<string, number> = { b: 1e9, billion: 1e9, m: 1e6, million: 1e6, k: 1e3, thousand: 1e3 }
  const unit = m[2]?.toLowerCase()
  return Math.round(Number(m[1]) * (unit ? mult[unit] ?? 1 : 1))
}

function absolutize(u: unknown, base: string): string | null {
  if (typeof u !== 'string' || !u) return null
  try { return new URL(u, base).toString() } catch { return null }
}

function parseEstimate(text: string): number | null {
  const m = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/)
  return m ? Number(m[1]) : null
}

function build(domain: string, hp: HomepageResult, rs: ResearchResult & { attempts: number }): CompanyRecord {
  const dropped: string[] = []
  const hpSource = hp.finalUrl ? [hp.finalUrl] : [] // only a URL the API returned counts as a source
  const fromHp = <T>(name: string, v: T | null | undefined): Fact<T> => {
    const empty = v === undefined || v === null || (Array.isArray(v) && v.length === 0) || v === ''
    if (empty) return { value: null, sources: [], method: 'extract.json' }
    if (hpSource.length === 0) { dropped.push(name); return { value: null, sources: [], method: 'extract.json' } }
    return { value: v as T, sources: hpSource, method: 'extract.json' }
  }
  const fromRs = <T>(name: string, line: ParsedLine | undefined, map: (l: ParsedLine) => T | null): Fact<T> => {
    if (!line || (!line.text.includes('|') && isUnknown(line.text))) return { value: null, sources: [], method: 'research' }
    const value = map(line)
    if (value === null) return { value: null, sources: [], method: 'research' }
    if (line.sources.length === 0) { dropped.push(name); return { value: null, sources: [], method: 'research' } }
    return { value, sources: line.sources, method: 'research' }
  }

  const d = hp.data ?? {}
  const L = rs.lines
  const lastRound = fromRs('last_round', L['last_round'], l => {
    const [stage, amount, date, leads] = l.text.split('|').map(s => s.trim())
    if ([stage, amount, date].every(isUnknown)) return null
    return {
      stage: isUnknown(stage) ? null : stage,
      amount_text: isUnknown(amount) ? null : amount,
      amount_usd: isUnknown(amount) ? null : parseUsd(amount),
      date: date && /^\d{4}-\d{2}(-\d{2})?$/.test(date) ? date : null,
      lead_investors: isUnknown(leads) ? [] : leads.split(/,\s*|\s+and\s+/).map(s => s.trim()).filter(Boolean),
    }
  })
  const news: Fact<NewsItem>[] = ['news_1', 'news_2', 'news_3']
    .map(k => fromRs<NewsItem>(k, L[k], l => {
      const [date, ...rest] = l.text.split('|').map(s => s.trim())
      const headline = rest.join(' | ')
      if (isUnknown(headline) || !headline) return null
      return { date: /^\d{4}-\d{2}(-\d{2})?$/.test(date) ? date : null, headline }
    }))
    .filter(f => f.value !== null)
    // research sometimes returns the same story twice; keep the first of identical headlines
    .filter((f, i, all) => all.findIndex(g => g.value!.headline.toLowerCase() === f.value!.headline.toLowerCase()) === i)

  const techValue = {
    technologies_named: d.technologies_named ?? [],
    integrations_named: d.integrations_named ?? [],
    public_api: typeof d.public_api === 'boolean' ? d.public_api : null,
    developer_docs_url: absolutize(d.developer_docs_url, hp.finalUrl ?? hp.requestedUrl),
    github_org: d.github_org ?? null,
  }
  const techEmpty = !techValue.technologies_named.length && !techValue.integrations_named.length && techValue.public_api === null && !techValue.developer_docs_url && !techValue.github_org

  const facts: CompanyRecord['facts'] = {
    name: fromHp('name', d.name),
    description: fromHp('description', d.description),
    industry: fromHp('industry', d.industry),
    categories: fromHp('categories', d.categories),
    headquarters: fromHp('headquarters', d.headquarters),
    products: fromHp('products', d.products),
    ownership: fromRs('ownership', L['ownership'], l => l.text),
    employees: fromRs('employees', L['employees'], l => ({ text: l.text, estimate: parseEstimate(l.text) })),
    total_funding: fromRs('total_funding', L['total_funding'], l => ({ text: l.text, usd: parseUsd(l.text) })),
    last_round: lastRound,
    recent_news: news,
    tech_signals: fromHp('tech_signals', techEmpty ? null : techValue),
  }

  const crm_upsert: CompanyRecord['crm_upsert'] = {
    domain,
    name: facts.name.value,
    description: facts.description.value,
    industry: facts.industry.value,
    city: facts.headquarters.value,
    numberofemployees: facts.employees.value?.estimate ?? null,
    total_funding_usd: facts.total_funding.value?.usd ?? null,
    last_funding_stage: facts.last_round.value?.stage ?? null,
    last_funding_amount_usd: facts.last_round.value?.amount_usd ?? null,
    last_funding_date: facts.last_round.value?.date ?? null,
    ownership: facts.ownership.value,
    latest_news_headline: news[0]?.value?.headline ?? null,
    latest_news_date: news[0]?.value?.date ?? null,
    developer_docs_url: facts.tech_signals.value?.developer_docs_url ?? null,
    enrichment_sources: [...new Set(Object.values(facts).flatMap(f => Array.isArray(f) ? f.flatMap(x => x.sources) : f.sources))].join(' '),
  }

  const record: CompanyRecord = {
    domain,
    enriched_at: new Date().toISOString(),
    facts,
    crm_upsert,
    provenance: {
      homepage: { requested_url: hp.requestedUrl, final_url: hp.finalUrl, retrieved_at: hp.retrievedAt, cache: hp.cache, trace_id: hp.traceId },
      research: { trace_id: rs.traceId, attempts: rs.attempts, actions: rs.actions, cited_pages: rs.cited, report: rs.report },
    },
    dropped_unsourced: dropped,
    errors: [hp.error && `homepage: ${hp.error}`, rs.error && `research: ${rs.error}`].filter(Boolean) as string[],
  }
  return record
}

async function enrich(domain: string) {
  const [hp, rs] = await Promise.all([extractHomepage(client, domain), research(client, domain)])
  const record = build(domain, hp, rs)
  const problems = validate(record)
  writeFileSync(`out/${domain}.json`, JSON.stringify(record, null, 2) + '\n')
  const credits = (hp.error ? 0 : CREDITS.extractJson) + (rs.actions ?? 0) * CREDITS.researchFastAction
  const line = {
    domain,
    homepage_ms: hp.ms, homepage_cache: hp.cache, homepage_error: hp.error,
    research_ms: rs.ms, research_first_event_ms: rs.msFirstEvent, research_attempts: rs.attempts, research_actions: rs.actions, research_error: rs.error,
    cited_pages: rs.cited.length,
    credits_estimate: credits,
    filled: {
      industry: record.facts.industry.value !== null,
      size: record.facts.employees.value !== null,
      funding: record.facts.total_funding.value !== null || record.facts.last_round.value !== null,
      news: record.facts.recent_news.length,
      tech_signals: record.facts.tech_signals.value !== null,
    },
    dropped_unsourced: record.dropped_unsourced,
    validation_problems: problems,
  }
  console.log(`${domain}: homepage ${hp.ms} ms${hp.error ? ' ERROR ' + hp.error : ''}, research ${rs.ms} ms${rs.error ? ' ERROR ' + rs.error : ''}, ${rs.cited.length} cited, news ${line.filled.news}, problems ${problems.length}`)
  // A company that was bought can redirect to its new owner's site: name both, so a person checks the record.
  const host = (url: string) => new URL(url).hostname.replace(/^www\./, '')
  if (hp.finalUrl && host(hp.finalUrl) !== host(hp.requestedUrl)) {
    console.error(`Check the owner: ${domain} now leads to ${hp.finalUrl}`)
  }
  return line
}

async function main() {
  mkdirSync('out', { recursive: true })
  const args = process.argv.slice(2)
  const domains = args.length ? args : readFileSync('domains.txt', 'utf8').split('\n').map((s: string) => s.trim()).filter(Boolean)
  const t0 = Date.now()
  const results: Awaited<ReturnType<typeof enrich>>[] = []
  const queue = [...domains]
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (queue.length) results.push(await enrich(queue.shift()!))
  }))
  results.sort((a, b) => domains.indexOf(a.domain) - domains.indexOf(b.domain))
  const n = results.length
  const pct = (k: (r: typeof results[number]) => boolean) => `${results.filter(k).length}/${n}`
  const summary = {
    ran_at: new Date().toISOString(),
    wall_clock_ms: Date.now() - t0,
    concurrency: CONCURRENCY,
    fill_rate: {
      industry: pct(r => r.filled.industry),
      size: pct(r => r.filled.size),
      funding: pct(r => r.filled.funding),
      news_any: pct(r => r.filled.news > 0),
      news_items_total: results.reduce((s, r) => s + r.filled.news, 0),
      tech_signals: pct(r => r.filled.tech_signals),
    },
    records_valid: pct(r => r.validation_problems.length === 0),
    errors: results.filter(r => r.homepage_error || r.research_error).map(r => ({ domain: r.domain, homepage: r.homepage_error, research: r.research_error })),
    dropped_unsourced_total: results.reduce((s, r) => s + r.dropped_unsourced.length, 0),
    credits_estimate_total: results.reduce((s, r) => s + r.credits_estimate, 0),
    research_retries: results.filter(r => r.research_attempts > 1).map(r => r.domain),
    results,
  }
  writeFileSync('out/run-summary.json', JSON.stringify(summary, null, 2) + '\n')
  console.log(JSON.stringify({ wall_clock_ms: summary.wall_clock_ms, fill_rate: summary.fill_rate, records_valid: summary.records_valid, errors: summary.errors.length, credits: summary.credits_estimate_total }, null, 2))
  if (summary.records_valid !== `${n}/${n}`) process.exitCode = 1
}

main()
