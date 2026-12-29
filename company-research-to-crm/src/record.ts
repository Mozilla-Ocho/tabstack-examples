// The CRM record this build writes. Every fact carries the URLs it came from.

export type Method = 'extract.json' | 'research'

export interface Fact<T> {
  value: T | null
  sources: string[] // http(s) URLs returned by the API: X-Tabstack-Final-Url, or resolved citedPages
  method: Method
}

export interface NewsItem {
  date: string | null
  headline: string
}

export interface LastRound {
  stage: string | null
  amount_usd: number | null
  amount_text: string | null
  date: string | null
  lead_investors: string[]
}

export interface CompanyRecord {
  domain: string
  enriched_at: string
  facts: {
    name: Fact<string>
    description: Fact<string>
    industry: Fact<string>
    categories: Fact<string[]>
    headquarters: Fact<string>
    products: Fact<string[]>
    ownership: Fact<string> // private | public (ticker) | acquired (by, date)
    employees: Fact<{ text: string; estimate: number | null }>
    total_funding: Fact<{ text: string; usd: number | null }>
    last_round: Fact<LastRound>
    recent_news: Fact<NewsItem>[]
    tech_signals: Fact<{
      technologies_named: string[]
      integrations_named: string[]
      public_api: boolean | null
      developer_docs_url: string | null
      github_org: string | null
    }>
  }
  // Flat property map in the shape a CRM company upsert takes (HubSpot-style names).
  crm_upsert: Record<string, string | number | null>
  provenance: {
    homepage: { requested_url: string; final_url: string | null; retrieved_at: string | null; cache: string | null; trace_id: string | null }
    research: { trace_id: string | null; attempts: number; actions: number | null; cited_pages: { n: number; title: string | null; url: string }[]; report: string }
  }
  dropped_unsourced: string[] // facts the API returned a value for but no source URL could be tied to
  errors: string[]
}

const isUrl = (s: unknown) => typeof s === 'string' && /^https?:\/\//.test(s)

// Working means check 3: every non-null fact has at least one http(s) source.
export function validate(r: CompanyRecord): string[] {
  const problems: string[] = []
  const check = (name: string, f: Fact<unknown>) => {
    if (f.value === null) return
    if (f.sources.length === 0) problems.push(`${name}: value without sources`)
    for (const s of f.sources) if (!isUrl(s)) problems.push(`${name}: bad source ${s}`)
  }
  for (const [k, v] of Object.entries(r.facts)) {
    if (Array.isArray(v)) v.forEach((f, i) => check(`${k}[${i}]`, f))
    else check(k, v as Fact<unknown>)
  }
  if (!r.domain) problems.push('domain missing')
  return problems
}
