// Analyst research brief.
// 1. /research answers one analyst question in each mode, timed.
// 2. /extract/json pulls market size claims and company financials as numbers, with provenance.
// 3. Writes runs/<stamp>/brief.md plus raw JSON.
import Tabstack from '@tabstack/sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QUESTION, COMPANY_IR_HOME, MARKET_SCHEMA, RELEASES_SCHEMA, FINANCIALS_SCHEMA } from './config.js';
import { renderBrief, type FigureRow, type ModeRun, type ExtractResult } from './brief.js';

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.');
  process.exit(1);
}

const client = new Tabstack();
const MODES = (process.env.MODES ?? 'fast').split(',').map((m) => m.trim()).filter(Boolean);
const MAX_MARKET_PAGES = Number(process.env.MAX_MARKET_PAGES ?? 8);
// A single slow page can hold a run for minutes. Cap each market page; a page that times out is reported, not retried.
const MARKET_PAGE_TIMEOUT_MS = Number(process.env.MARKET_PAGE_TIMEOUT_MS ?? 90_000);
// Pages that are not market sources: the company's own site and filings.
const NOT_MARKET = /(intuitive(surgical)?\.com|sec\.gov)/i;

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = join(import.meta.dirname, '..', 'runs', stamp);
mkdirSync(outDir, { recursive: true });
const save = (name: string, obj: unknown) => writeFileSync(join(outDir, name), typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2));
const log = (...a: unknown[]) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

// ---------- 1. research in each mode ----------
async function runResearch(mode: string): Promise<ModeRun> {
  const t0 = Date.now();
  const run: ModeRun = { mode, ok: false, wallMs: 0, firstEventMs: null, eventCounts: {}, events: [] };
  try {
    const { data: stream, response } = await client.agent
      .research({ query: QUESTION, mode: mode as 'fast' | 'balanced', nocache: true })
      .withResponse();
    run.httpTrace = response.headers.get('x-trace-id') ?? undefined;
    for await (const ev of stream) {
      const ms = Date.now() - t0;
      run.firstEventMs ??= ms;
      run.eventCounts[ev.event] = (run.eventCounts[ev.event] ?? 0) + 1;
      if (ev.event !== 'complete') run.events.push({ ms, event: ev.event, data: JSON.stringify(ev.data).slice(0, 300) });
      if (ev.event === 'complete') {
        run.complete = ev.data;
        run.ok = true;
        // A report with no cited pages cannot be checked against its sources, so treat it as a failed run.
        if (!(ev.data as any).metadata?.citedPages?.length) {
          run.ok = false;
          run.error = 'research completed with no cited pages';
        }
      }
      if (ev.event === 'error') {
        // The live payload carries message at the top level; the SDK type puts it under error.
        const data = ev.data as unknown as { error?: { message?: string }; message?: string };
        run.error = data.error?.message ?? data.message ?? JSON.stringify(ev.data);
      }
    }
  } catch (e: any) {
    run.error = `${e?.constructor?.name ?? 'Error'} ${e?.status ?? ''} ${String(e?.message ?? e)}`.trim();
  }
  run.wallMs = Date.now() - t0;
  log(`research ${mode}: ${run.ok ? 'complete' : 'FAILED ' + run.error} in ${(run.wallMs / 1000).toFixed(1)} s`);
  save(`research-${mode}.json`, run);
  return run;
}

// A run can fail late with an internal error, or complete with no cited pages. Retry a failed mode once by default.
const RESEARCH_RETRIES = Number(process.env.RESEARCH_RETRIES ?? 1);
async function researchWithRetry(mode: string): Promise<ModeRun> {
  const prior: ModeRun['priorAttempts'] = [];
  let run = await runResearch(mode);
  for (let i = 0; !run.ok && i < RESEARCH_RETRIES && !/40[03]/.test(run.error ?? ''); i++) {
    prior.push({ wallMs: run.wallMs, error: run.error, trace: run.httpTrace });
    log(`research ${mode}: retrying (${i + 1}/${RESEARCH_RETRIES})`);
    run = await runResearch(mode);
  }
  run.priorAttempts = prior;
  save(`research-${mode}.json`, run);
  return run;
}

// ---------- 2. extract helpers ----------
async function extractJson(url: string, schema: object, label: string, opts: { timeout?: number; maxRetries?: number } = {}): Promise<ExtractResult> {
  const t0 = Date.now();
  try {
    const { data, response } = await client.extract.json({ url, json_schema: schema, nocache: true }, opts).withResponse();
    const h = (k: string) => response.headers.get(k) ?? undefined;
    const r: ExtractResult = {
      url, label, ok: true, ms: Date.now() - t0, data,
      trace: h('x-trace-id'), finalUrl: h('x-tabstack-final-url'), originStatus: h('x-tabstack-origin-status'),
      retrievedAt: h('x-tabstack-retrieved-at'), checksum: h('x-tabstack-checksum'), cache: h('x-tabstack-cache'),
    };
    log(`extract ${label}: ${r.ms} ms origin=${r.originStatus} ${url}`);
    return r;
  } catch (e: any) {
    const r: ExtractResult = { url, label, ok: false, ms: Date.now() - t0, error: `${e?.constructor?.name} ${e?.status ?? ''} ${String(e?.message).slice(0, 300)}` };
    log(`extract ${label}: FAILED ${r.error} ${url}`);
    return r;
  }
}

// The real hrefs on a page, from extract.markdown with content 'full'. extract.json sometimes returns a link
// that is not on the page, so every link it returns is checked against this list.
async function pageLinks(url: string): Promise<{ links: Set<string>; trace?: string; error?: string }> {
  try {
    const { data, response } = await client.extract.markdown({ url, content: 'full', nocache: true }).withResponse();
    const links = new Set<string>();
    for (const m of data.content.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) links.add(m[1].replace(/^http:/, 'https:'));
    log(`markdown links on ${url}: ${links.size}`);
    return { links, trace: response.headers.get('x-trace-id') ?? undefined };
  } catch (e: any) {
    return { links: new Set(), error: String(e?.message) };
  }
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

// ---------- main ----------
log(`question: ${QUESTION.slice(0, 90)}...`);
log(`modes: ${MODES.join(', ')} (run in parallel on the identical question)`);
const t0 = Date.now();

// Research modes and the company's investor page run at the same time.
const [runs, releases, irLinks] = await Promise.all([
  Promise.all(MODES.map(researchWithRetry)),
  extractJson(COMPANY_IR_HOME, RELEASES_SCHEMA, 'ir-news-list'),
  pageLinks(COMPANY_IR_HOME),
]);

// Pick the deepest successful run as the brief's research source.
const order = ['fast', 'balanced'];
const okRuns = runs.filter((r) => r.ok).sort((a, b) => order.indexOf(b.mode) - order.indexOf(a.mode));
if (okRuns.length === 0) {
  save('brief.md', `# Brief failed\n\nNo research mode completed.\n\n${runs.map((r) => `- ${r.mode}: ${r.error}`).join('\n')}\n`);
  console.error('No research mode completed; see', outDir);
  process.exit(1);
}
const primary = okRuns[0];

// Market size pages: cited pages from every successful run, deduped, company IR pages excluded.
const seen = new Set<string>();
const marketUrls: string[] = [];
for (const r of okRuns) for (const p of r.complete?.metadata?.citedPages ?? []) {
  const u = p.url;
  if (!u || seen.has(u) || NOT_MARKET.test(u)) continue;
  seen.add(u); marketUrls.push(u);
}
const marketTargets = marketUrls.slice(0, MAX_MARKET_PAGES);

// Latest earnings release: from the investor news list, resolved against the page URL
// (a relative or rewritten link is possible), then the research's own cited release as a fallback.
const rel = ((releases.data as any)?.releases ?? []) as Array<{ title?: string; date?: string; url?: string }>;
const listed = rel.find((x) => /quarter|earnings|results/i.test(x.title ?? '') && x.url);
const abs = (u: string) => { try { return new URL(u, COMPANY_IR_HOME).href; } catch { return undefined; } };
const candidates: Array<{ title?: string; date?: string; url: string; via: string; rejected?: string }> = [];
if (listed?.url && abs(listed.url)) {
  const u = abs(listed.url)!;
  const onPage = irLinks.links.has(u.replace(/^http:/, 'https:'));
  candidates.push({ ...listed, url: u, via: listed.url.startsWith('http') ? 'investor news list' : `investor news list (relative link "${listed.url}" resolved)`,
    rejected: onPage ? undefined : irLinks.links.size === 0 ? 'page links could not be read, so the link could not be checked' : 'link returned by extract.json is not on the page' });
  if (!onPage) {
    // Use the page's real href for the same release, matched by slug prefix.
    const slug = u.split('/').pop() ?? '';
    const real = [...irLinks.links].find((l) => slug && l.split('/').pop()?.startsWith(slug) && l !== u);
    if (real) candidates.push({ ...listed, url: real, via: 'investor news list, href taken from the page markdown' });
  }
}
for (const r of okRuns) for (const c of r.complete?.metadata?.citedPages ?? []) {
  if (/intuitive(surgical)?\.com\/news-releases\/.*(quarter|earnings)/i.test(c.url) && !candidates.some((x) => x.url.replace(/^http:/, 'https:') === c.url.replace(/^http:/, 'https:')))
    candidates.push({ title: c.title, url: c.url, via: `cited by ${r.mode} research` });
}
for (const c of candidates) if (c.rejected) log(`release link rejected: ${c.url} (${c.rejected})`);

const marketPromise = pool(marketTargets, 4, (u) => extractJson(u, MARKET_SCHEMA, 'market', { timeout: MARKET_PAGE_TIMEOUT_MS, maxRetries: 0 }));
let earnings: (typeof candidates)[number] | undefined;
let finExtract: ExtractResult | undefined;
const finAttempts: ExtractResult[] = [];
// The period must belong to the release's listed year (run 2 got Q3 2019 from a rewritten link).
const listedYear = (listed?.date ?? '').match(/\b(20\d\d)\b/)?.[1];
for (const c of candidates.filter((x) => !x.rejected)) {
  const r = await extractJson(c.url, FINANCIALS_SCHEMA, 'financials');
  finAttempts.push(r);
  const d = r.data as any;
  const period = String(d?.period_label ?? '');
  if (r.ok && typeof d?.revenue_usd_millions === 'number' && (!listedYear || period.includes(listedYear))) { earnings = c; finExtract = r; break; }
  if (r.ok) r.error = typeof d?.revenue_usd_millions !== 'number' ? 'no revenue in result' : `period "${period}" is not from ${listedYear}`;
  log(`financials: rejected ${c.url} (${r.error}), trying next source`);
}
const marketExtracts = await marketPromise;

save('figures.json', { releases, irLinks: { count: irLinks.links.size, trace: irLinks.trace, error: irLinks.error }, candidates, earnings, finAttempts, marketExtracts, finExtract });

const md = renderBrief({
  question: QUESTION, runs, primary, releases, candidates, earnings, finAttempts, marketExtracts, finExtract,
  totalMs: Date.now() - t0, stamp,
});
save('brief.md', md.text);
log(`wrote ${join('runs', stamp, 'brief.md')} in ${((Date.now() - t0) / 1000).toFixed(1)} s total`);
log(`checks: ${md.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'} ${c.name}`).join(' | ')}`);
if (md.checks.some((c) => !c.pass)) process.exitCode = 2;

export type { FigureRow };
