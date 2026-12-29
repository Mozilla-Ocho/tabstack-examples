// Runs the 20 coding-agent questions through docs_lookup (/research, fast),
// one at a time as an agent would, and records latency, cost and an auto check.
import { writeFileSync, mkdirSync } from 'node:fs';
import { docsLookup, type LookupResult } from './tools.ts';
import { queries } from './queries.ts';
import { summary, s, stamp, isMain } from './stats.ts';

const nocache = process.argv.includes('--nocache');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const list = only ? queries.filter((q) => q.id.startsWith(only)) : queries;

type Row = { id: string; kind: string; question: string; key: string; result: LookupResult; auto: AutoCheck };
type AutoCheck = { verdictOk: boolean | null; patternsOk: boolean; missing: string[]; officialSources: number };

const OFFICIAL = /(python\.org|nodejs\.org|react\.dev|pandas\.pydata\.org|numpy\.org|readthedocs\.io|typescriptlang\.org|go\.dev|rust-lang\.org|expressjs\.com|nextjs\.org|github\.com\/openai|platform\.openai\.com|developer\.mozilla\.org|pydantic\.dev|github\.com\/(nodejs|facebook|pandas-dev|numpy|psf|microsoft|golang|rust-lang|expressjs|vercel|pydantic))/;

export async function runResearchBench(): Promise<Row[]> {
  const rows: Row[] = [];
  for (const [i, q] of list.entries()) {
    const result = await docsLookup({ question: q.question, library: q.library, nocache });
    const missing = q.expectPatterns.filter((re) => !re.test(result.answer)).map(String);
    const auto: AutoCheck = {
      verdictOk: q.expectVerdict ? result.verdict === q.expectVerdict : null,
      patternsOk: missing.length === 0,
      missing,
      officialSources: result.sources.filter((src) => OFFICIAL.test(src.url)).length,
    };
    rows.push({ id: q.id, kind: q.kind, question: q.question, key: q.key, result, auto });
    console.log(
      `${String(i + 1).padStart(2)} ${q.id.padEnd(30)} ${result.ok ? 'ok ' : 'ERR'} ` +
        `first ${s(result.timing.firstEventMs)} search-done ${s(result.timing.events['searching:end'])} ` +
        `complete ${s(result.timing.completeMs)} actions ${result.actions ?? '?'} ` +
        `sources ${result.sources.length} (official ${auto.officialSources}) ` +
        `verdict ${result.verdict ?? '-'}${q.expectVerdict ? (auto.verdictOk ? ' ✓' : ' ✗') : ''} ` +
        `patterns ${auto.patternsOk ? '✓' : '✗ ' + missing.join(' ')}` +
        (result.error ? ` error: ${result.error}` : ''),
    );
  }

  const ok = rows.filter((r) => r.result.ok);
  const sum = {
    calls: rows.length,
    ok: ok.length,
    nocache,
    complete: summary(ok.map((r) => r.result.timing.completeMs!)),
    firstEvent: summary(ok.map((r) => r.result.timing.firstEventMs!)),
    searchDone: summary(ok.map((r) => r.result.timing.events['searching:end'])),
    writing: summary(ok.map((r) => r.result.timing.completeMs! - (r.result.timing.events['writing:start'] ?? NaN))),
    actions: ok.reduce((a, r) => a + (r.result.actions ?? 0), 0),
    credits: ok.reduce((a, r) => a + (r.result.actions ?? 0), 0) * 250,
    sourcesPerAnswer: summary(ok.map((r) => r.result.sources.length)),
    answersWithOfficialSource: ok.filter((r) => r.auto.officialSources > 0).length,
    verdictChecks: rows.filter((r) => r.auto.verdictOk !== null).length,
    verdictCorrect: rows.filter((r) => r.auto.verdictOk === true).length,
    verdictMissing: rows.filter((r) => r.auto.verdictOk !== null && r.result.verdict === null).length,
    patternsPassed: rows.filter((r) => r.auto.patternsOk).length,
  };
  console.log('\nSummary', JSON.stringify(sum, null, 2));

  mkdirSync('runs', { recursive: true });
  const file = `runs/research-${nocache ? 'nocache-' : ''}${stamp()}.json`;
  writeFileSync(file, JSON.stringify({ summary: sum, rows }, null, 2));
  console.log(`wrote ${file}`);
  return rows;
}

if (isMain(import.meta.url)) await runResearchBench();
