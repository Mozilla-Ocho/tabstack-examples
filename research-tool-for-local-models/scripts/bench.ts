// Latency: Tabstack against what a SearXNG user gets, written to results/bench.json.
// SearXNG runs locally (docker, see README) and is queried the way Open WebUI queries it.
import { writeFileSync, mkdirSync } from "node:fs";
import { webResearch, readUrl } from "../src/tabstack.ts";

const SEARXNG = process.env.SEARXNG_URL ?? "http://localhost:18080";
const ROUNDS = Number(process.env.BENCH_ROUNDS ?? 1);

const QUESTIONS = [
  "When is the next full moon?",
  "What is the latest Ollama release version?",
  "What is the latest Open WebUI release?",
  "What is the current Node.js LTS version?",
  "Who won the most recent Nobel Prize in Physics?",
];

const URLS = [
  "https://ollama.com/blog",
  "https://docs.searxng.org/admin/settings/settings_outgoing.html",
  "https://github.com/open-webui/open-webui/releases",
  "https://nodejs.org/en/about/previous-releases",
  "https://en.wikipedia.org/wiki/Full_moon",
];

type Row = Record<string, unknown> & { kind: string; ms: number; ok: boolean };
const rows: Row[] = [];

async function timed<T>(fn: () => Promise<T>): Promise<{ v?: T; ms: number; err?: string }> {
  const t0 = performance.now();
  try {
    const v = await fn();
    return { v, ms: performance.now() - t0 };
  } catch (e) {
    return { ms: performance.now() - t0, err: e instanceof Error ? e.message : String(e) };
  }
}

type SxResult = { url: string; title: string };
async function searxng(q: string): Promise<{ results: SxResult[]; unresponsive: unknown[] }> {
  // Open WebUI's search_searxng params: q, format=json, pageno=1, safesearch=1, language=all
  const u = `${SEARXNG}/search?${new URLSearchParams({ q, format: "json", pageno: "1", safesearch: "1", language: "all" })}`;
  const res = await fetch(u, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`SearXNG ${res.status}`);
  const d = (await res.json()) as { results: SxResult[]; unresponsive_engines: unknown[] };
  return { results: d.results, unresponsive: d.unresponsive_engines };
}

async function rawFetch(url: string): Promise<number> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "Mozilla/5.0" } });
  return (await res.text()).length;
}

for (let round = 1; round <= ROUNDS; round++) {
  for (const q of QUESTIONS) {
    // A. SearXNG links only
    const sx = await timed(() => searxng(q));
    rows.push({ kind: "searxng_links", round, q, ms: sx.ms, ok: !!sx.v && sx.v.results.length > 0, results: sx.v?.results.length ?? 0, unresponsive: sx.v?.unresponsive ?? [], err: sx.err });

    const top3 = (sx.v?.results ?? []).slice(0, 3).map((r) => r.url);
    if (top3.length) {
      // B. SearXNG + raw fetch of the top 3 pages (Open WebUI's default loader path): time to page content
      const b = await timed(() => Promise.allSettled(top3.map(rawFetch)));
      const okB = b.v?.filter((s) => s.status === "fulfilled").length ?? 0;
      rows.push({ kind: "searxng_plus_raw_fetch_top3", round, q, ms: sx.ms + b.ms, ok: okB > 0, pagesOk: okB, fetchMs: b.ms });

      // D. SearXNG + Tabstack /extract/markdown of the top 3 (keep SearXNG, swap the loader)
      const d = await timed(() => Promise.allSettled(top3.map((u) => readUrl(u))));
      const okD = d.v?.filter((s) => s.status === "fulfilled").length ?? 0;
      rows.push({ kind: "searxng_plus_extract_top3", round, q, ms: sx.ms + d.ms, ok: okD > 0, pagesOk: okD, extractMs: d.ms, credits: okD * 10 });
    }

    // C. Tabstack /research fast: time to a cited answer
    const r = await timed(() => webResearch(q));
    rows.push({ kind: "research_fast", round, q, ms: r.ms, ok: !!r.v && r.v.sources.length > 0, firstEventMs: r.v?.firstEventMs, sources: r.v?.sources.length ?? 0, actions: r.v?.actions, credits: (r.v?.actions ?? 0) * 250, traceId: r.v?.traceId, err: r.err });
    console.log(`round ${round} | ${q} | searxng ${Math.round(sx.ms)} ms | research ${Math.round(r.ms)} ms`);
  }
}

// E. /extract/markdown on links a user would paste: cached, fresh, and effort levels
for (const url of URLS) {
  for (const [label, opts] of [
    ["extract_default_1", {}],
    ["extract_default_2", {}],
    ["extract_nocache_standard", { nocache: true }],
    ["extract_nocache_min", { nocache: true, effort: "min" as const }],
  ] as const) {
    const e = await timed(() => readUrl(url, opts));
    rows.push({ kind: label, url, ms: e.ms, ok: !!e.v, cache: e.v?.cache, chars: e.v?.content.length, traceId: e.v?.traceId, credits: e.v ? 10 : 0, err: e.err });
  }
  console.log(`extract | ${url} done`);
}

// F. Balanced mode once (Team or Pro plan only; about 1,050 credits and minutes). Opt in: BENCH_BALANCED=1
if (process.env.BENCH_BALANCED === "1") {
const bal = await timed(() => webResearch(QUESTIONS[0], { mode: "balanced" }));
rows.push({ kind: "research_balanced", q: QUESTIONS[0], ms: bal.ms, ok: !!bal.v, sources: bal.v?.sources.length ?? 0, actions: bal.v?.actions, credits: (bal.v?.actions ?? 0) * 350, traceId: bal.v?.traceId, err: bal.err });
}

// Summary
function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}
const kinds = [...new Set(rows.map((r) => r.kind))];
const summary = kinds.map((k) => {
  const rs = rows.filter((r) => r.kind === k);
  const ok = rs.filter((r) => r.ok);
  const ms = ok.map((r) => r.ms);
  const credits = rs.reduce((a, r) => a + (Number(r.credits) || 0), 0);
  return {
    kind: k,
    n: rs.length,
    ok: ok.length,
    p50_ms: ms.length ? Math.round(pct(ms, 50)) : null,
    p90_ms: ms.length ? Math.round(pct(ms, 90)) : null,
    max_ms: ms.length ? Math.round(Math.max(...ms)) : null,
    credits,
  };
});
console.table(summary);

mkdirSync("results", { recursive: true });
writeFileSync("results/bench.json", JSON.stringify({ at: new Date().toISOString(), searxng: SEARXNG, rounds: ROUNDS, summary, rows }, null, 2));
console.log("Written to results/bench.json");
