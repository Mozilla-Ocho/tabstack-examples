// One command: Flow A (topic -> cited outline) and Flow B (URL -> content brief) against the live API.
import { flowA } from './flow-a.ts';
import { flowB } from './flow-b.ts';
import { runLog, writeJson } from './lib.ts';

const TOPIC = process.env.TOPIC ?? 'How are content marketing teams measuring and improving their visibility in AI answer engines (answer engine optimization) in 2026?';
const URLS = (process.env.URLS ?? 'https://en.wikipedia.org/wiki/Content_marketing,https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching,https://react.dev/learn').split(',');
const BALANCED = process.argv.includes('--balanced');

const t0 = Date.now();
const results: any = { a: null, aBalanced: null, b: [] as any[], errors: [] as string[] };
const [a, ...b] = await Promise.allSettled([flowA(TOPIC, 'fast'), ...URLS.map(u => flowB(u))]);
if (a.status === 'fulfilled') results.a = a.value.checks; else results.errors.push(`A: ${a.reason?.message ?? a.reason}`);
b.forEach((r, i) => r.status === 'fulfilled' ? results.b.push({ url: URLS[i], ...r.value.checks, quotes: undefined }) : results.errors.push(`B ${URLS[i]}: ${(r as any).reason?.message}`));
if (BALANCED) {
  try { results.aBalanced = (await flowA(TOPIC, 'balanced')).checks; } catch (e: any) { results.errors.push(`A balanced: ${e?.status ?? ''} ${e?.message ?? e}`); }
}
writeJson('out/run-log.json', { finished_at: new Date().toISOString(), total_ms: Date.now() - t0, calls: runLog });
writeJson('out/summary.json', results);
console.log(JSON.stringify(results, null, 2));
const pass = results.a && results.a.schema_errors.length === 0 && results.a.sections >= 4 && results.a.all_sources_cited
  && results.b.length === URLS.length && results.b.every((x: any) => x.schema_errors.length === 0 && x.verbatim_rate >= 0.8);
console.log(pass ? 'WORKING: all checks passed' : 'NOT WORKING: see out/summary.json');
process.exitCode = pass ? 0 : 1;
