// Renders brief.md: mode comparison, market size claims, competitors, financials with a cross-check.
export interface ModeRun {
  mode: string;
  ok: boolean;
  wallMs: number;
  firstEventMs: number | null;
  eventCounts: Record<string, number>;
  events: Array<{ ms: number; event: string; data: string }>;
  httpTrace?: string;
  complete?: any;
  error?: string;
  priorAttempts?: Array<{ wallMs: number; error?: string; trace?: string }>;
}
export interface ExtractResult {
  url: string; label: string; ok: boolean; ms: number; data?: any; error?: string;
  trace?: string; finalUrl?: string; originStatus?: string; retrievedAt?: string; checksum?: string; cache?: string;
}
export interface FigureRow { metric: string; value: number | string | null; unit: string }

const RATE: Record<string, number> = { fast: 250, balanced: 350 }; // credits per action, docs.tabstack.ai/pricing
const s = (ms: number | null | undefined) => (ms == null || Number.isNaN(ms) ? 'n/a' : (ms / 1000).toFixed(1));
const words = (t?: string) => (t ? t.split(/\s+/).filter(Boolean).length : 0);
const esc = (v: unknown) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

// ---------- cross-check a figure against a research report ----------
type Kind = 'usd_m' | 'usd' | 'pct' | 'count' | 'text';
// "non-GAAP", "non GAAP", "nonGAAP", and the hyphen written as U+2010 to U+2013.
const NON_GAAP = 'non[\\s\\-\u2010\u2011\u2012\u2013]?gaap';
const METRICS: Array<{ key: string; label: string; kind: Kind; re: RegExp }> = [
  { key: 'revenue_usd_millions', label: 'Revenue (USD m)', kind: 'usd_m', re: /revenue/i },
  { key: 'revenue_growth_pct', label: 'Revenue growth YoY (%)', kind: 'pct', re: /revenue/i },
  { key: 'gaap_net_income_usd_millions', label: 'GAAP net income (USD m)', kind: 'usd_m', re: /net income/i },
  { key: 'gaap_diluted_eps_usd', label: 'GAAP diluted EPS (USD)', kind: 'usd', re: /\bEPS\b|per (diluted )?share/i },
  { key: 'non_gaap_diluted_eps_usd', label: 'Non-GAAP diluted EPS (USD)', kind: 'usd', re: new RegExp(`${NON_GAAP}.*(EPS|per share)|(EPS|per share).*${NON_GAAP}`, 'i') },
  { key: 'worldwide_procedure_growth_pct', label: 'Worldwide procedure growth (%)', kind: 'pct', re: /procedure/i },
  { key: 'systems_placed', label: 'da Vinci systems placed', kind: 'count', re: /plac/i },
  { key: 'installed_base_systems', label: 'Installed base (systems)', kind: 'count', re: /installed base/i },
  { key: 'full_year_procedure_growth_guidance', label: 'FY procedure growth guidance', kind: 'text', re: /guidance|expects?|outlook/i },
];

// Split on newlines and on sentence ends followed by a capital or markdown bold, so "Inc. was" stays together.
export const splitSentences = (t: string) => t.split(/\n+|(?<=[.;])\s+(?=[A-Z*])/);

function numbersIn(sentence: string, kind: Kind): number[] {
  const out: number[] = [];
  const re = /(\$)?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(billion|million|bn\b|%|percent)?/gi;
  for (const m of sentence.matchAll(re)) {
    const dollar = !!m[1];
    let v = Number(m[2].replace(/,/g, ''));
    const suf = (m[3] ?? '').toLowerCase();
    if (kind === 'pct') { if (suf === '%' || suf === 'percent') out.push(v); continue; }
    if (kind === 'usd_m') {
      if (suf === 'billion' || suf === 'bn') v *= 1000;
      else if (suf !== 'million') continue;
      out.push(v); continue;
    }
    if (kind === 'usd') { if (dollar && !suf) out.push(v); continue; }
    if (kind === 'count') { if (!dollar && !suf && v >= 10 && (v < 1900 || v > 2100)) out.push(v); continue; }
  }
  return out;
}

export function crossCheck(report: string | undefined, key: string, value: unknown): string {
  const m = METRICS.find((x) => x.key === key)!;
  if (!report) return 'no report';
  if (value == null || value === '') return 'not extracted';
  let sentences = splitSentences(report).filter((x) => m.re.test(x));
  // EPS: split each sentence into clauses labelled GAAP or non-GAAP and keep only the matching ones, so
  // "non-GAAP EPS was $3.00", "$3.00, on a non-GAAP basis" and "rose to $3.00 from $2.60" (still non-GAAP)
  // are not read as GAAP, and a GAAP figure is not read as the non-GAAP one.
  if (key === 'gaap_diluted_eps_usd') sentences = sentences.map((x) => epsClauses(x, 'gaap'));
  if (key === 'non_gaap_diluted_eps_usd') sentences = sentences.map((x) => epsClauses(x, 'non'));
  if (m.kind === 'text') {
    const nums = String(value).match(/\d+(?:\.\d+)?/g) ?? [];
    const hit = sentences.find((x) => nums.length > 0 && nums.every((n) => x.includes(n)));
    return hit ? 'match' : sentences.length ? 'not matched (check wording)' : 'not stated';
  }
  const v = Number(value);
  const found = sentences.flatMap((x) => numbersIn(x, m.kind));
  if (found.length === 0) return 'not stated';
  const tol = m.kind === 'pct' ? 0.5 : m.kind === 'usd' ? 0.011 : m.kind === 'count' ? 0.5 : Math.max(1, v * 0.01);
  if (found.some((f) => Math.abs(f - v) <= tol)) return 'match';
  return `differs: report has ${[...new Set(found)].slice(0, 4).join(', ')}`;
}

// A clause with no GAAP term takes the label of the next clause when that one is a trailing qualifier:
// a term and no EPS figure, after a comma, not opening with "while", "but" and the like, and with no later
// clause that holds an EPS figure of its own ("$1.49, on a non-GAAP basis"). Otherwise it carries the label
// before it, so in "EPS was $1.20; on a non-GAAP basis, EPS was $1.49" the qualifier labels the figure after it.
// A figure here is one the EPS check would read: a per-share dollar amount, not a year, a percentage or "$2.1 billion".
const hasEps = (c: string) => numbersIn(c, 'usd').length > 0;
function epsClauses(sentence: string, want: 'gaap' | 'non'): string {
  const nonGaap = new RegExp(NON_GAAP, 'i');
  const parts = sentence.split(/(;|,\s|\s(?:and|while|whereas|but|versus|vs\.?|compared (?:with|to)|from)\s)/i);
  const clauses = parts.filter((_, i) => i % 2 === 0);
  const seps = parts.filter((_, i) => i % 2 === 1); // seps[i] sits between clauses[i] and clauses[i + 1]
  const labels = clauses.map((c) => (nonGaap.test(c) ? 'non' : /\bGAAP\b/i.test(c) ? 'gaap' : ''));
  for (let i = clauses.length - 2; i >= 0; i--) {
    const laterFigure = clauses.slice(i + 2).some((c, k) => hasEps(c) && !labels[i + 2 + k]);
    const trailing = seps[i].startsWith(',') && !/^\s*(while|but|whereas|and|however)\b/i.test(clauses[i + 1]) && !laterFigure;
    if (!labels[i] && labels[i + 1] && !hasEps(clauses[i + 1]) && trailing) labels[i] = labels[i + 1];
  }
  for (let i = 1; i < labels.length; i++) if (!labels[i]) labels[i] = labels[i - 1];
  return clauses.filter((_, i) => (want === 'non' ? labels[i] === 'non' : labels[i] !== 'non')).join('; ');
}

const SUFFIX = /[,\s]+(plc|inc\.?|incorporated|corp\.?|corporation|ltd\.?|limited|llc|co\.?|company|holdings?|group|international|technologies|ag|sa|n\.v\.|medtech)$/i;
// A leading city in a company's legal name ("Shanghai MicroPort MedBot") that reports usually leave out.
const LEADING_CITY = /^(shanghai|beijing|shenzhen|suzhou|hangzhou|tianjin|guangzhou|tokyo|seoul)\s+/i;
const AND = '\u0000';

// Name variants to look for: the name without legal suffixes or a "(Group)" note, and the same
// without a leading city ("Shanghai MicroPort MedBot (Group) Co., Ltd." -> "MicroPort MedBot").
function nameVariants(name: string): string[] {
  let n = name.replace(/\((?:group|holdings?)\)/gi, ' ').replace(/\s+/g, ' ').trim();
  for (let prev = ''; prev !== n; ) { prev = n; n = n.replace(SUFFIX, '').trim(); }
  const noCity = n.replace(LEADING_CITY, '');
  return noCity !== n && noCity.includes(' ') ? [n, noCity] : [n];
}

function namePattern(name: string): string {
  return name
    .replace(/\s*(?:&|\+|\band\b)\s*/gi, AND) // "&", "+" and "and" are the same: swap before escaping
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
    .split(AND).join('\\s*(?:&|\\+|and)\\s*');
}

export function nameInReport(name: string, report: string): boolean {
  return nameVariants(name).some((v) => new RegExp(`(^|[^\\w])${namePattern(v)}($|[^\\w])`, 'i').test(report));
}

// ---------- render ----------
export function renderBrief(a: {
  question: string; runs: ModeRun[]; primary: ModeRun; releases: ExtractResult; earnings?: { title?: string; date?: string; url: string; via: string }; finAttempts: ExtractResult[]; candidates: Array<{ url: string; via: string; rejected?: string }>;
  marketExtracts: ExtractResult[]; finExtract?: ExtractResult; totalMs: number; stamp: string;
}) {
  const L: string[] = [];
  const checks: Array<{ name: string; pass: boolean }> = [];
  const p = a.primary;
  L.push(`# Analyst brief: surgical robotics market and Intuitive Surgical`, '');
  L.push(`Generated ${a.stamp.replace('T', ' ')} UTC in ${s(a.totalMs)} s. Research source for this brief: \`${p.mode}\` mode. Every figure below links to the page it came from.`, '');
  L.push(`**Question sent to /research (identical in every mode):** ${a.question}`, '');

  // Mode comparison
  L.push(`## 1. Research modes on the same question`, '');
  L.push(`| Mode | Status | Wall time (s) | First event (s) | Billed actions | Credits | Cited pages | Claims | Pages analyzed | Queries run | Query complexity | Report words | Gap evaluations | Trace |`);
  L.push(`|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const r of a.runs) {
    const md = r.complete?.metadata ?? {};
    const cited = md.citedPages ?? [];
    const claims = cited.reduce((n: number, c: any) => n + (c.claims?.length ?? 0), 0);
    const actions = r.complete?.usage?.actions;
    const credits = actions != null && RATE[r.mode] ? actions * RATE[r.mode] : 'n/a';
    const queries = (md.executedQueries ?? []).flat().length;
    L.push(`| ${r.mode} | ${r.ok ? 'complete' : 'failed: ' + esc(r.error).slice(0, 120)} | ${s(r.wallMs)} | ${s(r.firstEventMs)} | ${actions ?? 'n/a'} | ${credits} | ${cited.length} | ${claims} | ${md.totalPagesAnalyzed ?? 'n/a'} | ${queries} | ${md.queryComplexity ?? 'n/a'} | ${words(r.complete?.report)} | ${(md.gapEvaluations ?? []).length} | \`${r.httpTrace ?? ''}\` |`);
  }
  for (const r of a.runs) for (const pa of r.priorAttempts ?? []) L.push('', `Failed earlier attempt, ${r.mode}: ${s(pa.wallMs)} s, trace \`${pa.trace ?? ''}\`, ${esc(pa.error).slice(0, 200)}. The table shows the retry.`);
  L.push('', 'Event types per mode:', '');
  for (const r of a.runs) L.push(`- **${r.mode}:** ${Object.entries(r.eventCounts).map(([k, v]) => `${k} ×${v}`).join(', ') || 'none'}`);
  checks.push({ name: 'every requested research mode completed', pass: a.runs.length > 0 && a.runs.every((r) => r.ok) });
  L.push('');

  // Market size
  L.push(`## 2. Market size claims (extracted as numbers from the cited pages)`, '');
  const all: Array<any> = [];
  for (const e of a.marketExtracts) for (const x of e.data?.market_size_estimates ?? []) if (x?.value != null) all.push({ ...x, src: e });
  const dedupe = new Set<string>();
  const est = all.filter((x) => {
    const k = `${x.value}|${String(x.unit ?? '').toLowerCase()}|${x.year}|${x.src.url}`;
    if (dedupe.has(k)) return false; dedupe.add(k); return true;
  });
  const money = (x: any) => /usd|\$|dollar|billion|million/i.test(x.unit ?? '') && !/percent|%|procedure|unit|system/i.test(x.unit ?? '');
  const headline = est.filter((x) => money(x) && x.year && (x.scope === 'whole market' || (!x.scope && x.market_name)) && !/^(u\.?s\.?|united states|north america|europe|asia|china|japan|india)/i.test(x.geography ?? ''));
  if (headline.length) {
    L.push(`Whole-market estimates (${headline.length} of ${est.length} distinct figures; the rest are segment, regional or company figures kept in \`figures.json\`):`, '');
    L.push(`| Market | Geography | Value | Year | Forecast | CAGR (%) | Period | Publisher | Source | Origin | Retrieved |`);
    L.push(`|---|---|---|---|---|---|---|---|---|---|---|`);
    for (const x of headline) L.push(`| ${esc(x.market_name)} | ${esc(x.geography)} | ${x.value} ${esc(x.unit)} | ${x.year ?? ''} | ${x.is_forecast == null ? '' : x.is_forecast ? 'yes' : 'no'} | ${x.cagr_percent ?? ''} | ${esc(x.forecast_period)} | ${esc(x.publisher)} | [${host(x.src.url)}](${x.src.url}) | ${x.src.originStatus ?? ''} | ${x.src.retrievedAt ?? ''} |`);
    const byScope: Record<string, number> = {};
    for (const x of est) if (!headline.includes(x)) byScope[x.scope ?? 'unlabeled'] = (byScope[x.scope ?? 'unlabeled'] ?? 0) + 1;
    L.push('', `Other figures by scope: ${Object.entries(byScope).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.`);
  } else L.push('No whole-market size figures were extracted.');
  const failed = a.marketExtracts.filter((e) => !e.ok);
  const empty = a.marketExtracts.filter((e) => e.ok && !(e.data?.market_size_estimates ?? []).some((x: any) => x?.value != null));
  L.push('', `Pages read: ${a.marketExtracts.length}; with figures: ${a.marketExtracts.length - failed.length - empty.length}; no figures: ${empty.length}; failed: ${failed.length}.`);
  for (const e of failed) L.push(`- failed: ${e.url} (${esc(e.error).slice(0, 160)})`);
  for (const e of empty) L.push(`- no figures: ${e.url} (origin status ${e.originStatus ?? 'unknown'})`);
  checks.push({ name: '3+ market size claims with value, year and URL', pass: headline.filter((x) => x.year && x.src.url).length >= 3 });
  L.push('');

  // Report market figures vs the page each one cites
  L.push(`### Market figures in the \`${a.primary.mode}\` report, checked against the page they cite`, '');
  const cited = a.primary.complete?.metadata?.citedPages ?? [];
  const norm = (u: string) => u.replace(/^http:/, 'https:').replace(/\/$/, '');
  const byUrl = new Map(a.marketExtracts.map((e) => [norm(e.url), e]));
  const rows: string[] = [];
  let verified = 0, unverified = 0, unread = 0;
  for (const sent of splitSentences(a.primary.complete?.report ?? '')) {
    const marks = [...sent.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
    const nums = [...sent.matchAll(/\$?\s?(\d+(?:\.\d+)?)\s*(billion|bn)/gi)].map((m) => Number(m[1]));
    if (!marks.length || !nums.length) continue;
    for (const n of nums) {
      const onPage: number[] = [], notFound: number[] = [], notRead: number[] = [];
      for (const mk of marks) {
        const page = cited[mk - 1];
        const ex = page ? byUrl.get(norm(page.url)) : undefined;
        if (!ex || !ex.ok) { notRead.push(mk); continue; }
        const vals = (ex.data?.market_size_estimates ?? []).map((x: any) => (/million/i.test(x.unit ?? '') ? x.value / 1000 : x.value));
        (vals.some((v: number) => Math.abs(v - n) < 0.006) ? onPage : notFound).push(mk);
      }
      const status = onPage.length ? 'on the page' : notRead.length ? 'page not read by extract' : 'not found on the page';
      if (status === 'on the page') verified++; else if (status === 'not found on the page') unverified++; else unread++;
      const links = marks.map((mk) => `[${mk}] [${host(cited[mk - 1]?.url ?? '')}](${cited[mk - 1]?.url ?? ''})`).join(', ');
      const detail = [onPage.length ? `on [${onPage.join('], [')}]` : '', notFound.length ? `not on [${notFound.join('], [')}]` : '', notRead.length ? `not read: [${notRead.join('], [')}]` : ''].filter(Boolean).join('; ');
      rows.push(`| ${n} billion | ${links} | ${status} (${detail}) |`);
    }
  }
  if (rows.length) { L.push(`| Figure in report | Cited page | Extracted from that page |`, `|---|---|---|`, ...rows); }
  L.push('', `On the page: ${verified}; not found on the page: ${unverified}; page not read: ${unread}. "Not found" means extract.json did not return that number from the cited page; it can be a figure the page states in a form the schema missed, or a figure the report misattributed. Each one needs a look before it goes in front of a client.`, '');

  // Competitors
  L.push(`## 3. Competitors named on the cited pages`, '');
  const comp = new Map<string, { name: string; systems: Set<string>; urls: Set<string> }>();
  for (const e of a.marketExtracts) for (const c of e.data?.companies_named ?? []) {
    if (!c?.company || /intuitive/i.test(c.company)) continue;
    const k = c.company.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(inc|corp|corporation|plc|ltd|limited|co)$/, '');
    const cur = comp.get(k) ?? { name: c.company, systems: new Set(), urls: new Set() };
    if (c.systems) cur.systems.add(c.systems);
    cur.urls.add(e.url);
    comp.set(k, cur);
  }
  const report = p.complete?.report as string | undefined;
  const compRows = [...comp.values()].sort((x, y) => y.urls.size - x.urls.size);
  if (compRows.length) {
    L.push(`| Company | Systems (as the pages name them) | Pages naming it | In ${p.mode} report | Sources |`);
    L.push(`|---|---|---|---|---|`);
    for (const c of compRows.slice(0, 15)) {
      // Match the company name as a phrase, without legal suffixes ("Medtronic plc" -> "Medtronic"),
      // so "Think Surgical" does not match the word "think" and "Stryker Corporation" still matches "Stryker".
      const inReport = report ? nameInReport(c.name, report) : false;
      L.push(`| ${esc(c.name)} | ${esc([...c.systems].slice(0, 3).join('; '))} | ${c.urls.size} | ${inReport ? 'yes' : 'no'} | ${[...c.urls].slice(0, 2).map((u) => `[${host(u)}](${u})`).join(', ')} |`);
    }
  } else L.push('No competitors were extracted.');
  checks.push({ name: '3+ competitors traceable to a cited page', pass: compRows.length >= 3 });
  L.push('');

  // Financials
  L.push(`## 4. Intuitive Surgical, latest reported quarter (extracted from the company's release)`, '');
  const f = a.finExtract;
  if (a.earnings?.url && f?.ok) {
    L.push(`Source: [${esc(a.earnings.title)}](${a.earnings.url})${a.earnings.date ? ` (${esc(a.earnings.date)})` : ''}, found via ${esc(a.earnings.via)}. Period: **${esc(f.data?.period_label)}**. Origin status ${f.originStatus ?? 'unknown'}, retrieved ${f.retrievedAt ?? 'unknown'}, ${f.checksum ?? 'no checksum'}, cache ${f.cache ?? 'unknown'}, trace \`${f.trace ?? ''}\`.`, '');
    for (const c of a.candidates.filter((x) => x.rejected)) L.push(`- Link rejected before use: ${c.url} (${esc(c.rejected)}; via ${esc(c.via)})`);
    for (const x of a.finAttempts.filter((r) => r.url !== f.url)) L.push(`- Source rejected after extraction: ${x.url} (${esc(x.error ?? 'no revenue in result')})`);
    L.push('');
    const modeHeads = a.runs.filter((r) => r.ok).map((r) => r.mode);
    L.push(`| Metric | Extracted value | ${modeHeads.map((m) => `${m} report`).join(' | ')} |`);
    L.push(`|---|---|${modeHeads.map(() => '---').join('|')}|`);
    let numeric = 0;
    for (const m of METRICS) {
      const v = f.data?.[m.key];
      if (typeof v === 'number') numeric++;
      L.push(`| ${m.label} | ${v ?? 'null'} | ${a.runs.filter((r) => r.ok).map((r) => crossCheck(r.complete?.report, m.key, v)).join(' | ')} |`);
    }
    checks.push({ name: 'revenue plus 3+ more figures with URL, retrieved-at and origin status', pass: typeof f.data?.revenue_usd_millions === 'number' && numeric >= 4 && !!f.originStatus && !!f.retrievedAt });
    const revStatus = a.runs.filter((r) => r.ok).map((r) => crossCheck(r.complete?.report, 'revenue_usd_millions', f.data?.revenue_usd_millions));
    const okReports = a.runs.filter((r) => r.ok).map((r) => r.complete?.report);
    const compared = METRICS.filter((m) => f.data?.[m.key] != null)
      .every((m) => okReports.length > 0 && okReports.every((rep) => crossCheck(rep, m.key, f.data?.[m.key]) !== 'no report'));
    checks.push({ name: 'every extracted figure compared with each report', pass: numeric >= 4 && compared });
    checks.push({ name: 'extracted revenue matches at least one research report', pass: revStatus.includes('match') });
    L.push('', '"match" means the report states the same number within rounding; "differs" lists the numbers the report gives in sentences about that metric (which can include a prior-year or another figure in the same sentence); "not stated" means the report has no number for it.');
  } else {
    L.push(`Could not read the earnings release. News list: ${a.releases.ok ? `${(a.releases.data?.releases ?? []).length} releases, none matched` : a.releases.error}.`);
    checks.push({ name: 'revenue plus 3+ more figures with URL, retrieved-at and origin status', pass: false });
    checks.push({ name: 'every extracted figure compared with each report', pass: false });
    checks.push({ name: 'extracted revenue matches at least one research report', pass: false });
  }
  L.push('');

  // Reports
  for (const r of [p, ...a.runs.filter((x) => x.ok && x !== p)]) {
    const cited = r.complete?.metadata?.citedPages ?? [];
    L.push(`## ${r === p ? '5' : 'Appendix'}. Research report, \`${r.mode}\` mode`, '');
    L.push(r.complete?.report ?? '(none)', '');
    L.push(`Cited pages (${cited.length}); marker [n] is entry n:`, '');
    cited.forEach((c: any, i: number) => L.push(`${i + 1}. [${esc(c.title ?? '(untitled)')}](${c.url})${c.claims?.length ? ` (${c.claims.length} claims)` : ''}`));
    L.push('');
  }

  L.push(`## Checks`, '');
  for (const c of checks) L.push(`- ${c.pass ? 'PASS' : 'FAIL'}: ${c.name}`);
  return { text: L.join('\n') + '\n', checks };
}
