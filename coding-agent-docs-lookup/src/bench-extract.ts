// fetch_docs_page (/extract/markdown) on the official docs page behind each
// question: once cold (nocache: true), once warm (cache allowed).
import { writeFileSync, mkdirSync } from 'node:fs';
import { fetchDocsPage } from './tools.ts';
import { queries } from './queries.ts';
import { summary, s, stamp, isMain } from './stats.ts';

export async function runExtractBench() {
  const urls = [...new Set(queries.map((q) => q.docsUrl))];
  const rows: Array<Record<string, unknown>> = [];
  for (const url of urls) {
    for (const pass of ['cold', 'warm'] as const) {
      const r = await fetchDocsPage({ url, nocache: pass === 'cold' });
      // does the page text contain the answer the agent needs? (first expect pattern of any query on this URL)
      const pats = queries.filter((q) => q.docsUrl === url).flatMap((q) => q.expectPatterns.slice(0, 1));
      const fullText = r.markdown; // trimmed to 24k chars, what the agent would see
      const answerInPage = pats.some((re) => re.test(fullText));
      rows.push({ pass, ...r, markdown: undefined, head: r.markdown.slice(0, 160), answerInPage });
      console.log(
        `${pass.padEnd(4)} ${r.ok ? 'ok ' : 'ERR'} ${s(r.latencyMs).padStart(6)} cache=${r.cache ?? '-'} ` +
          `chars=${r.chars}${r.truncated ? ' (trimmed)' : ''}${r.retriedWithMax ? ' retried-max' : ''} ` +
          `answer-in-first-24k=${answerInPage ? 'y' : 'n'} ${url}${r.error ? '  ' + r.error : ''}`,
      );
    }
  }
  const okCold = rows.filter((r) => r.pass === 'cold' && r.ok);
  const okWarm = rows.filter((r) => r.pass === 'warm' && r.ok);
  const sum = {
    urls: urls.length,
    coldOk: okCold.length,
    warmOk: okWarm.length,
    cold: summary(okCold.map((r) => r.latencyMs as number)),
    warm: summary(okWarm.map((r) => r.latencyMs as number)),
    retriedWithMax: rows.filter((r) => r.retriedWithMax).length,
    failures: rows.filter((r) => !r.ok).map((r) => ({ url: r.url, pass: r.pass, error: r.error, traceId: r.traceId })),
    credits: rows.filter((r) => r.ok).length * 10,
  };
  console.log('\nSummary', JSON.stringify(sum, null, 2));
  mkdirSync('runs', { recursive: true });
  const file = `runs/extract-${stamp()}.json`;
  writeFileSync(file, JSON.stringify({ summary: sum, rows }, null, 2));
  console.log(`wrote ${file}`);
}

if (isMain(import.meta.url)) await runExtractBench();
