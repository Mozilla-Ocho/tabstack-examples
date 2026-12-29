// Due diligence brief with cited adverse media,
// an enforcement filing PDF read, and a tariff PDF read, each checked
// against the bytes the script downloads itself.
//
// Run: npm start   (TABSTACK_API_KEY must be set in the environment)
// Options (env): ENTITY, ENTITY_DETAILS, RESEARCH_MODE=fast|balanced, FILING_URL, TARIFF_URL, DEEP_REVIEW=0|1
// The built-in checks assume the default entity and documents.

import Tabstack from '@tabstack/sdk';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const ENTITY = process.env.ENTITY ?? 'Wells Fargo & Company';
// Details that tell the research step which entity you mean, so similar names are excluded.
const ENTITY_DETAILS =
  process.env.ENTITY_DETAILS ??
  '(NYSE: WFC), the US bank holding company headquartered in San Francisco, and its subsidiary Wells Fargo Bank, N.A.';
const RESEARCH_MODE = (process.env.RESEARCH_MODE ?? 'fast') as 'fast' | 'balanced';
const FILING_URL =
  process.env.FILING_URL ??
  'https://files.consumerfinance.gov/f/documents/cfpb_wells-fargo-na-2022_consent-order_2022-12.pdf';
const TARIFF_URL =
  process.env.TARIFF_URL ?? 'https://www.pnm.com/documents/d/pnm.com/25th-revised-rate-no-3b';
const DEEP_REVIEW = process.env.DEEP_REVIEW !== '0';

// Credit rates from docs.tabstack.ai/pricing (2026-12-29).
const CREDITS = { researchFast: 250, researchBalanced: 350, extractJson: 50, extractMarkdown: 10 };

// Domains treated as official sources: government, regulators, courts.
const OFFICIAL_SUFFIXES = ['.gov', '.mil', '.uscourts.gov'];
const OFFICIAL_HOSTS = ['finra.org', 'fca.org.uk', 'occ.treas.gov'];

if (!process.env.TABSTACK_API_KEY) {
  console.error('TABSTACK_API_KEY is not set. Export it, then run again.');
  process.exit(1);
}

const client = new Tabstack(); // reads TABSTACK_API_KEY from the environment
const runDate = new Date().toISOString().slice(0, 10);
const calls: CallRecord[] = [];

interface CallRecord {
  step: string;
  endpoint: string;
  url?: string;
  ms: number;
  traceId?: string | null;
  credits: number;
  ok: boolean;
  error?: string;
  headers?: Record<string, string | null>;
}

const PROVENANCE_HEADERS = [
  'x-tabstack-final-url',
  'x-tabstack-origin-status',
  'x-tabstack-retrieved-at',
  'x-tabstack-checksum',
  'x-tabstack-cache',
  'age',
  'x-trace-id',
];

function pickHeaders(h: Headers): Record<string, string | null> {
  return Object.fromEntries(PROVENANCE_HEADERS.map((k) => [k, h.get(k)]));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function isOfficial(url: string): boolean {
  const host = hostOf(url);
  return OFFICIAL_SUFFIXES.some((s) => host.endsWith(s)) || OFFICIAL_HOSTS.some((h) => host === h || host.endsWith('.' + h));
}

// ---------- 1. Adverse media screening with /research ----------

async function screen(entity: string) {
  const query =
    `Adverse media and regulatory screening for ${entity} ${ENTITY_DETAILS} ` +
    `List enforcement actions, consent orders, civil money penalties, sanctions violations, criminal cases, ` +
    `and major civil litigation or settlements from 2016 to today. For each: date, regulator or court, ` +
    `what it was about, the amount, and whether it is still in force or was terminated. ` +
    `Prefer primary sources from regulators and courts. Do not include unrelated entities with similar names.`;

  const started = Date.now();
  let firstEventMs: number | null = null;
  let traceId: string | null = null;
  let eventCount = 0;
  const iterations: number[] = [];

  try {
    const stream = await client.agent.research({ query, mode: RESEARCH_MODE, nocache: true });
    for await (const event of stream) {
      eventCount++;
      if (firstEventMs === null) firstEventMs = Date.now() - started;
      switch (event.event) {
        case 'task:trace_context':
          traceId = event.data.traceId;
          break;
        case 'iteration:start':
          iterations.push(event.data.iteration);
          process.stderr.write(`  research iteration ${event.data.iteration}/${event.data.maxIterations}\n`);
          break;
        case 'error': {
          const ms = Date.now() - started;
          // Read the message defensively: the error payload shape can differ from the SDK type.
          const data = event.data as unknown as { error?: { message?: string }; message?: string };
          const message = data.error?.message ?? data.message ?? JSON.stringify(event.data);
          calls.push({ step: 'screen', endpoint: '/research', ms, traceId, credits: 0, ok: false, error: message });
          throw new Error(`research error event: ${message}`);
        }
        case 'complete': {
          const ms = Date.now() - started;
          const actions = event.data.usage?.actions ?? null;
          const rate = RESEARCH_MODE === 'balanced' ? CREDITS.researchBalanced : CREDITS.researchFast;
          const credits = actions === null ? rate : actions * rate;
          calls.push({ step: 'screen', endpoint: `/research (${RESEARCH_MODE})`, ms, traceId, credits, ok: true });
          const cited = event.data.metadata.citedPages ?? [];
          return {
            query,
            report: event.data.report,
            cited: cited.map((p, i) => ({
              n: i + 1,
              url: p.url,
              title: p.title ?? '(untitled)',
              host: hostOf(p.url),
              official: isOfficial(p.url),
              relevance: p.relevance ?? null,
              reliability: p.reliability ?? null,
              claims: p.claims ?? [],
            })),
            executedQueries: (event.data.metadata.executedQueries ?? []).flat(),
            totalPagesAnalyzed: event.data.metadata.totalPagesAnalyzed ?? null,
            // Untyped extras: record what the stream actually carries beyond the SDK types.
            metadataKeys: Object.keys(event.data.metadata),
            completeKeys: Object.keys(event.data),
            metrics: (event.data.metadata as unknown as Record<string, unknown>).metrics ?? (event.data as unknown as Record<string, unknown>).metrics ?? null,
            usageActions: actions,
            credits,
            ms,
            firstEventMs,
            eventCount,
            traceId,
          };
        }
      }
    }
    throw new Error('research stream ended without a complete event');
  } catch (err) {
    if (!calls.some((c) => c.step === 'screen')) {
      calls.push({ step: 'screen', endpoint: '/research', ms: Date.now() - started, traceId, credits: 0, ok: false, error: String(err) });
    }
    throw err;
  }
}

// ---------- 2. Structured reads with /extract/json (and /extract/markdown for the text check) ----------

async function extractJson<T>(step: string, url: string, json_schema: Record<string, unknown>) {
  const started = Date.now();
  try {
    const { data, response } = await client.extract.json({ url, json_schema, nocache: true }).withResponse();
    const headers = pickHeaders(response.headers);
    calls.push({ step, endpoint: '/extract/json', url, ms: Date.now() - started, traceId: headers['x-trace-id'], credits: CREDITS.extractJson, ok: true, headers });
    return { data: data as T, headers };
  } catch (err) {
    const e = err as { status?: number; message?: string; headers?: Headers };
    calls.push({ step, endpoint: '/extract/json', url, ms: Date.now() - started, traceId: e.headers?.get?.('x-trace-id') ?? null, credits: 0, ok: false, error: `${e.status ?? ''} ${e.message ?? err}` });
    throw err;
  }
}

async function extractMarkdown(step: string, url: string) {
  const started = Date.now();
  try {
    const { data, response } = await client.extract.markdown({ url, nocache: true }).withResponse();
    const headers = pickHeaders(response.headers);
    calls.push({ step, endpoint: '/extract/markdown', url, ms: Date.now() - started, traceId: headers['x-trace-id'], credits: CREDITS.extractMarkdown, ok: true, headers });
    return { content: data.content ?? '', headers };
  } catch (err) {
    const e = err as { status?: number; message?: string; headers?: Headers };
    calls.push({ step, endpoint: '/extract/markdown', url, ms: Date.now() - started, traceId: e.headers?.get?.('x-trace-id') ?? null, credits: 0, ok: false, error: `${e.status ?? ''} ${e.message ?? err}` });
    throw err;
  }
}

// Download the same document ourselves, so the checksum Tabstack reports can be compared byte for byte.
async function sha256Of(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tabstack-examples checksum verification)' }, redirect: 'follow' });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, bytes: buf.length, contentType: res.headers.get('content-type'), sha256: 'sha256:' + createHash('sha256').update(buf).digest('hex') };
}

// Is this number present in the document text in any common written form?
function numberInText(value: number, text: string): boolean {
  // Compare whole numbers, not substrings, so 23.8 does not match inside 123.85.
  const strip = (n: string) => (n.includes('.') ? n.replace(/0+$/, '').replace(/\.$/, '') : n);
  const tokens = new Set((text.replace(/[,$]/g, '').match(/\d+(?:\.\d+)?/g) ?? []).map(strip));
  const forms = new Set<string>([String(value), value.toFixed(2), value.toFixed(4), value.toFixed(5), value.toFixed(6)]);
  for (const f of forms) {
    if (tokens.has(strip(f))) return true;
  }
  if (value >= 1e9) {
    const b = (value / 1e9).toString();
    if (new RegExp(`(?<![\\d.])\\$?${b.replace('.', '\\.')}\\s*billion`, 'i').test(text)) return true;
  }
  if (value >= 1e6) {
    const m = (value / 1e6).toString();
    if (new RegExp(`(?<![\\d.])\\$?${m.replace('.', '\\.')}\\s*million`, 'i').test(text)) return true;
  }
  // cents written as e.g. 5.123¢ for a value in dollars
  if (value < 1) {
    const cents = +(value * 100).toFixed(4);
    if (new RegExp(`(?<![\\d.])${String(cents).replace('.', '\\.')}\\s*¢`).test(text)) return true;
  }
  return false;
}

const FILING_SCHEMA = {
  type: 'object',
  properties: {
    respondent: { type: 'string', description: 'The legal name of the respondent the order is issued against' },
    issuing_agency: { type: 'string', description: 'The agency that issued the order' },
    document_type: { type: 'string', description: 'For example Consent Order' },
    administrative_proceeding_number: { type: 'string', description: 'The File No. or docket number on the first page, for example 2022-CFPB-0011' },
    order_date: { type: 'string', description: 'The date the order was issued or signed, as written in the document' },
    civil_money_penalty_usd: { type: 'number', description: 'The civil money penalty the respondent must pay, in US dollars, as a plain number' },
    minimum_redress_usd: { type: 'number', description: 'The minimum amount of consumer redress the respondent must pay, in US dollars, as a plain number. Null if the order sets no minimum' },
    laws_violated: { type: 'array', items: { type: 'string' }, description: 'Statutes the order finds were violated, as named in the document' },
    products_affected: { type: 'array', items: { type: 'string' }, description: 'Consumer products or practices covered, such as auto loans, mortgages, deposit accounts' },
  },
  required: ['respondent', 'issuing_agency', 'civil_money_penalty_usd'],
};

interface Filing {
  respondent?: string | null;
  issuing_agency?: string | null;
  document_type?: string | null;
  administrative_proceeding_number?: string | null;
  order_date?: string | null;
  civil_money_penalty_usd?: number | null;
  minimum_redress_usd?: number | null;
  laws_violated?: string[] | null;
  products_affected?: string[] | null;
}

const TARIFF_SCHEMA = {
  type: 'object',
  properties: {
    utility: { type: 'string', description: 'The utility company that issued the tariff' },
    rate_schedule: { type: 'string', description: 'The rate schedule number, for example Rate No. 3B' },
    revision: { type: 'string', description: 'The revision as printed, for example 25th Revised' },
    title: { type: 'string', description: 'The schedule title, for example General Power Service Time-of-Use' },
    advice_notice: { type: 'string', description: 'The advice notice number printed on the tariff, if any' },
    effective_date: { type: 'string', description: 'The effective date printed on the tariff, as written' },
    rates: {
      type: 'array',
      description: 'Every priced charge in the rate schedule. One row per charge, per season and time period where the tariff splits them',
      items: {
        type: 'object',
        properties: {
          program: { type: 'string', description: 'The rate program or section the charge sits under, for example Time-of-Use (TOU) Rate or Time-of-Day (TOD) Rate Pilot' },
          charge: { type: 'string', description: 'Charge name, for example Customer Charge, Demand Charge, Energy Charge' },
          season: { type: 'string', description: 'Summer, Non-Summer or All, as printed' },
          period: { type: 'string', description: 'On-Peak, Off-Peak or All, as printed' },
          amount: { type: 'number', description: 'The price as a plain number exactly as printed, in dollars' },
          unit: { type: 'string', description: 'The unit as printed, for example per month, per kW, per kWh' },
        },
        required: ['charge', 'amount', 'unit'],
      },
    },
  },
  required: ['utility', 'rate_schedule', 'rates'],
};

interface Tariff {
  utility?: string | null;
  rate_schedule?: string | null;
  revision?: string | null;
  title?: string | null;
  advice_notice?: string | null;
  effective_date?: string | null;
  rates?: { program?: string | null; charge?: string | null; season?: string | null; period?: string | null; amount?: number | null; unit?: string | null }[] | null;
}

const DEEP_SCHEMA = {
  type: 'object',
  properties: {
    actions: {
      type: 'array',
      description: `Enforcement actions, penalties or legal proceedings against ${ENTITY} or its subsidiaries described on this page`,
      items: {
        type: 'object',
        properties: {
          date: { type: 'string' },
          authority: { type: 'string', description: 'Regulator or court' },
          summary: { type: 'string' },
          penalty_usd: { type: 'number', description: 'Civil money penalty or fine in US dollars, as a plain number' },
          redress_usd: { type: 'number', description: 'Consumer redress, relief or restitution in US dollars, as a plain number' },
          status: { type: 'string', description: 'In force, terminated, pending, as stated' },
        },
      },
    },
  },
};

async function readDocument<T>(label: string, url: string, schema: Record<string, unknown>) {
  const [extracted, text, local] = await Promise.all([
    extractJson<T>(`${label}: extract.json`, url, schema),
    extractMarkdown(`${label}: extract.markdown (text check)`, url),
    sha256Of(url),
  ]);
  const checksum = extracted.headers['x-tabstack-checksum'];
  return {
    url,
    data: extracted.data,
    headers: extracted.headers,
    markdownHeaders: text.headers,
    text: text.content,
    local,
    checksumMatches: checksum !== null && checksum === local.sha256,
  };
}

// ---------- Run ----------

function fmtUsd(n: number | null | undefined) {
  return typeof n === 'number' ? '$' + n.toLocaleString('en-US') : 'null';
}

async function main() {
  await mkdir('results', { recursive: true });
  const t0 = Date.now();
  console.error(`Screening "${ENTITY}" with /research (${RESEARCH_MODE}), and reading 2 PDFs with /extract/json`);

  const [screening, filing, tariff] = await Promise.all([
    screen(ENTITY),
    readDocument<Filing>('filing', FILING_URL, FILING_SCHEMA),
    readDocument<Tariff>('tariff', TARIFF_URL, TARIFF_SCHEMA),
  ]);

  // Deeper review: structure the first official page the research cited.
  let deep: { url: string; data: unknown; headers: Record<string, string | null> } | null = null;
  const firstOfficial = screening.cited.find((c) => c.official && !/\.pdf($|\?)/i.test(c.url));
  if (DEEP_REVIEW && firstOfficial) {
    try {
      const r = await extractJson<unknown>('deep review: extract.json', firstOfficial.url, DEEP_SCHEMA);
      deep = { url: firstOfficial.url, data: r.data, headers: r.headers };
    } catch (err) {
      console.error(`deep review failed on ${firstOfficial.url}: ${err}`);
    }
  }

  // ---------- Checks (Working means) ----------
  const f = filing.data;
  const tr = tariff.data;
  const rateRows = (tr.rates ?? []).filter((r) => typeof r.amount === 'number');
  const rateChecks = rateRows.map((r) => ({ ...r, inText: numberInText(r.amount as number, tariff.text) }));
  const knownActions = /consumer financial protection bureau|cfpb|asset cap|federal reserve|fake accounts|sales practices|occ|comptroller/i;
  const checks = {
    a_research_complete_3plus_cited: screening.cited.length >= 3,
    a_official_source_cited: screening.cited.some((c) => c.official),
    b_report_names_known_action: knownActions.test(screening.report),
    c_filing_penalty_1_7b: f.civil_money_penalty_usd === 1_700_000_000,
    c_filing_respondent: /wells fargo bank/i.test(f.respondent ?? ''),
    c_filing_penalty_in_text: typeof f.civil_money_penalty_usd === 'number' && numberInText(f.civil_money_penalty_usd, filing.text),
    d_tariff_has_rate_rows: rateRows.length > 0,
    d_tariff_all_amounts_in_text: rateChecks.length > 0 && rateChecks.every((r) => r.inText),
    e_filing_cache_bypass: filing.headers['x-tabstack-cache'] === 'bypass',
    e_tariff_cache_bypass: tariff.headers['x-tabstack-cache'] === 'bypass',
    e_filing_checksum_matches_download: filing.checksumMatches,
    e_tariff_checksum_matches_download: tariff.checksumMatches,
  };
  const totalCredits = calls.reduce((s, c) => s + c.credits, 0);
  const wallMs = Date.now() - t0;

  // ---------- Brief ----------
  const lines: string[] = [];
  lines.push(`# Due diligence brief: ${ENTITY}`, '');
  lines.push(`Run ${new Date().toISOString()}. Tabstack \`/research\` (${RESEARCH_MODE}) and \`/extract/json\`, all calls with \`nocache: true\`. This brief is research input for an investigator; it is not a risk score or a decision.`, '');
  lines.push('## Adverse media and enforcement findings', '');
  lines.push(screening.report.trim(), '');
  lines.push('## Sources cited', '');
  lines.push('| # | Source | Domain | Official | Relevance | Reliability |', '|---|---|---|---|---|---|');
  for (const c of screening.cited) {
    lines.push(`| ${c.n} | [${c.title.replace(/\|/g, '/')}](${c.url}) | ${c.host} | ${c.official ? 'yes' : 'no'} | ${c.relevance ?? ''} | ${c.reliability ?? ''} |`);
  }
  // [n] markers map to cited page n. Any other marker has no source to check, so say so.
  const unresolved = [...screening.report.matchAll(/\[([^\[\]]+)\](?!\()/g)]
    .map(([, m]) => m)
    // A grouped marker such as [1, 2] resolves when every part does.
    .filter((m) => !m.split(/\s*,\s*/).every((p) => /^\d+$/.test(p) && screening.cited[Number(p) - 1]));
  if (unresolved.length) {
    lines.push('', `Citation markers with no matching cited page (treat those statements as unsourced): ${[...new Set(unresolved)].map((m) => `\`[${m}]\``).join(', ')}.`);
  }
  lines.push('', `${screening.cited.filter((c) => c.official).length} of ${screening.cited.length} cited sources are on official domains. Pages analyzed: ${screening.totalPagesAnalyzed ?? 'n/a'}. Queries run: ${screening.executedQueries.map((q) => `"${q}"`).join('; ')}.`, '');

  if (deep) {
    lines.push('## Deeper review of the first official source', '', `Source: ${deep.url} (\`X-Tabstack-Cache: ${deep.headers['x-tabstack-cache']}\`)`, '', '```json', JSON.stringify(deep.data, null, 2), '```', '');
  }

  lines.push('## Filing read: enforcement record', '', `Source: ${FILING_URL}`, '');
  lines.push('| Field | Extracted |', '|---|---|');
  lines.push(`| Respondent | ${f.respondent ?? 'null'} |`);
  lines.push(`| Issuing agency | ${f.issuing_agency ?? 'null'} |`);
  lines.push(`| Document | ${f.document_type ?? 'null'} |`);
  lines.push(`| Proceeding number | ${f.administrative_proceeding_number ?? 'null'} |`);
  lines.push(`| Order date | ${f.order_date ?? 'null'} |`);
  lines.push(`| Civil money penalty | ${fmtUsd(f.civil_money_penalty_usd)} (in PDF text: ${checks.c_filing_penalty_in_text ? 'yes' : 'no'}) |`);
  lines.push(`| Minimum redress | ${fmtUsd(f.minimum_redress_usd)}${typeof f.minimum_redress_usd === 'number' ? ` (in PDF text: ${numberInText(f.minimum_redress_usd, filing.text) ? 'yes' : 'no'})` : ''} |`);
  lines.push(`| Laws violated | ${(f.laws_violated ?? []).join('; ')} |`);
  lines.push(`| Products affected | ${(f.products_affected ?? []).join('; ')} |`, '');

  lines.push('## Tariff read: rate rows', '', `Source: ${TARIFF_URL}`, '');
  lines.push(`${tr.utility ?? ''}, ${tr.rate_schedule ?? ''}, ${tr.revision ?? ''}, ${tr.title ?? ''}. Advice notice: ${tr.advice_notice ?? 'null'}. Effective: ${tr.effective_date ?? 'null'}.`, '');
  lines.push('| Program | Charge | Season | Period | Amount | Unit | Amount in PDF text |', '|---|---|---|---|---|---|---|');
  for (const r of rateChecks) {
    lines.push(`| ${r.program ?? ''} | ${r.charge ?? ''} | ${r.season ?? ''} | ${r.period ?? ''} | ${r.amount} | ${r.unit ?? ''} | ${r.inText ? 'yes' : 'NO'} |`);
  }
  lines.push('');

  lines.push('## Provenance: which bytes were read', '');
  lines.push('| Document | Final URL | Origin status | Retrieved at | Cache | Tabstack checksum | Our download | Match |', '|---|---|---|---|---|---|---|---|');
  for (const [name, d] of [['Filing', filing], ['Tariff', tariff]] as const) {
    const h = d.headers;
    lines.push(`| ${name} | ${h['x-tabstack-final-url'] ?? '(not sent)'} | ${h['x-tabstack-origin-status'] ?? '(not sent)'} | ${h['x-tabstack-retrieved-at'] ?? '(not sent)'} | ${h['x-tabstack-cache'] ?? '(not sent)'} | \`${(h['x-tabstack-checksum'] ?? '(not sent)').slice(0, 23)}…\` | ${d.local.bytes} bytes, \`${d.local.sha256.slice(0, 23)}…\` | ${d.checksumMatches ? 'yes' : 'NO'} |`);
  }
  lines.push('');

  lines.push('## Calls, latency and credits', '');
  lines.push('| Step | Endpoint | Seconds | Credits | Trace id |', '|---|---|---|---|---|');
  for (const c of calls) lines.push(`| ${c.step} | ${c.endpoint} | ${(c.ms / 1000).toFixed(1)} | ${c.credits} | ${c.traceId ?? ''} |`);
  lines.push('', `Research: first event after ${((screening.firstEventMs ?? 0) / 1000).toFixed(1)} s, ${screening.eventCount} events, \`usage.actions\` = ${screening.usageActions ?? 'not sent'}. Total credits (computed from docs rates): ${totalCredits}. Wall time: ${(wallMs / 1000).toFixed(1)} s.`, '');

  lines.push('## Checks', '', '| Check | Result |', '|---|---|');
  for (const [k, v] of Object.entries(checks)) lines.push(`| ${k} | ${v ? 'pass' : 'FAIL'} |`);
  lines.push('');

  const briefPath = `results/brief-${runDate}-${RESEARCH_MODE}.md`;
  const jsonPath = `results/run-${runDate}-${RESEARCH_MODE}.json`;
  await writeFile(briefPath, lines.join('\n'));
  await writeFile(
    jsonPath,
    JSON.stringify(
      {
        entity: ENTITY,
        mode: RESEARCH_MODE,
        screening: { ...screening },
        filing: { url: FILING_URL, data: f, headers: filing.headers, markdownHeaders: filing.markdownHeaders, local: filing.local, textChars: filing.text.length },
        tariff: { url: TARIFF_URL, data: tr, rateChecks, headers: tariff.headers, markdownHeaders: tariff.markdownHeaders, local: tariff.local, textChars: tariff.text.length },
        deep,
        calls,
        checks,
        totalCredits,
        wallMs,
      },
      null,
      2,
    ),
  );
  // Keep the PDF text Tabstack returned, for review of the extraction.
  await writeFile(`results/filing-${runDate}.md`, filing.text);
  await writeFile(`results/tariff-${runDate}.md`, tariff.text);

  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(`Brief: ${briefPath}\nRecord: ${jsonPath}\nCredits: ${totalCredits}  Wall: ${(wallMs / 1000).toFixed(1)} s`);
  console.log(failed.length ? `Checks failed: ${failed.join(', ')}` : 'All checks passed');
  process.exitCode = failed.length ? 2 : 0;
}

main().catch((err) => {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : err);
  console.error(JSON.stringify(calls, null, 2));
  process.exit(1);
});
