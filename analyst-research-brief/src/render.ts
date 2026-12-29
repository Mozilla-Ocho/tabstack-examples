// Re-render brief.md from a saved run folder without calling the API: npx tsx src/render.ts runs/<stamp>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QUESTION } from './config.js';
import { renderBrief, type ModeRun } from './brief.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: tsx src/render.ts runs/<stamp>'); process.exit(1); }
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const order = ['fast', 'balanced'];
const runs: ModeRun[] = readdirSync(dir).filter((f) => /^research-.*\.json$/.test(f)).map(read)
  .sort((a: ModeRun, b: ModeRun) => order.indexOf(a.mode) - order.indexOf(b.mode));
const primary = [...runs].filter((r) => r.ok).sort((a, b) => order.indexOf(b.mode) - order.indexOf(a.mode))[0];
const f = read('figures.json');
const stamp = dir.replace(/\/$/, '').split('/').pop()!;
const md = renderBrief({ question: QUESTION, runs, primary, releases: f.releases, candidates: f.candidates ?? [], earnings: f.earnings,
  finAttempts: f.finAttempts ?? [], marketExtracts: f.marketExtracts, finExtract: f.finExtract, totalMs: NaN, stamp });
// The run log holds the total time; a re-render does not know it.
writeFileSync(join(dir, 'brief.md'), md.text);
console.log(md.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'} ${c.name}`).join('\n'));
