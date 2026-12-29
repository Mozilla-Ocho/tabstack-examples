// Step 1: /extract/json on the company's homepage. Fields adapted from the
// Tabstack schema library's b2b-intel/company-profile, limited to what a
// company's own homepage states.
import Tabstack from '@tabstack/sdk'

export const homepageSchema = {
  type: 'object',
  description: "A company's own marketing homepage. Read only what the page itself states about the company.",
  properties: {
    name: { type: 'string', description: 'Commonly used company name, from the header, logo alt text, footer or og:site_name.' },
    description: { type: 'string', description: 'One-sentence description of what the company sells, from the hero text or meta description.' },
    industry: { type: 'string', description: 'Primary industry in 1 to 4 words (for example "Developer tools", "CRM software", "Cloud infrastructure"), inferred from what the page says the product does.' },
    categories: { type: 'array', items: { type: 'string' }, description: 'Up to 5 short category tags for the product, from the page.' },
    headquarters: { type: 'string', description: 'Headquarters city and country if the page or its footer states an address. null if the page does not state one.' },
    products: { type: 'array', items: { type: 'string' }, description: 'Names of products or product lines listed on the page (navigation, product menu, hero). Max 8.' },
    technologies_named: { type: 'array', items: { type: 'string' }, description: 'Programming languages, frameworks, runtimes, clouds and AI models the page names as supported or used (for example "Python", "TypeScript", "Next.js", "AWS", "GPUs"). Only names written on the page. Max 12.' },
    integrations_named: { type: 'array', items: { type: 'string' }, description: 'Third-party products the page says it integrates with (for example "Slack", "Salesforce", "GitHub"). Only names written on the page. Max 12.' },
    public_api: { type: 'boolean', description: 'true if the page mentions a public API, SDK or developer platform for customers; false if the page describes the product and mentions none; null if unclear.' },
    developer_docs_url: { type: 'string', description: 'Absolute URL of the developer documentation or API docs link on the page, if present.' },
    github_org: { type: 'string', description: 'GitHub organization URL or name linked from the page (header, footer), if present.' },
  },
} as const

export interface HomepageResult {
  data: Record<string, any> | null
  requestedUrl: string
  finalUrl: string | null
  retrievedAt: string | null
  cache: string | null
  traceId: string | null
  ms: number
  error: string | null
}

export async function extractHomepage(client: Tabstack, domain: string): Promise<HomepageResult> {
  const requestedUrl = `https://${domain}`
  const t0 = Date.now()
  try {
    const { data, response } = await client.extract
      .json({ url: requestedUrl, json_schema: homepageSchema as any })
      .withResponse()
    const h = (n: string) => response.headers.get(n)
    return {
      data: data as Record<string, any>,
      requestedUrl,
      finalUrl: h('x-tabstack-final-url'),
      retrievedAt: h('x-tabstack-retrieved-at'),
      cache: h('x-tabstack-cache'),
      traceId: h('x-trace-id'),
      ms: Date.now() - t0,
      error: null,
    }
  } catch (err: any) {
    const status = err?.status ? `${err.status} ` : ''
    return { data: null, requestedUrl, finalUrl: null, retrievedAt: null, cache: null, traceId: err?.headers?.get?.('x-trace-id') ?? null, ms: Date.now() - t0, error: `${status}${err?.message ?? String(err)}` }
  }
}
