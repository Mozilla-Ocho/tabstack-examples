// Import a help center as markdown chunks with source URLs, for a support bot.
//
// Tabstack has no endpoint that lists a site's URLs, so steps 1 and 2 (discovery) are ours:
// read the index, category and section pages with /extract/markdown content: 'full',
// pull the links out of the markdown, follow Zendesk pagination, and dedupe.
// Step 3 reads each article and one PDF with content: 'main'. Step 4 chunks by heading.
//
// Run: npm start   (TABSTACK_API_KEY from the environment)

import { fileURLToPath } from "node:url";
import Tabstack, { APIError } from "@tabstack/sdk";
import { mkdirSync, writeFileSync } from "node:fs";

const INDEX_URL = process.env.HELP_CENTER_INDEX ?? "https://support.signal.org/hc/en-us";
const PDF_URL = process.env.HELP_CENTER_PDF ?? "https://signal.org/docs/specifications/x3dh/x3dh.pdf";
const ARTICLE_TARGET = Number(process.env.ARTICLE_TARGET ?? 25);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 4);
const MAX_SECTION_PAGES = 3; // per section, following ?page=N
const CHUNK_MAX_CHARS = 1800;
const CREDITS_PER_CALL = 10; // docs pricing: Extract (Markdown) = 10 credits per call

if (!process.env.TABSTACK_API_KEY) {
  console.error("Set TABSTACK_API_KEY first.");
  process.exit(1);
}

const client = new Tabstack();
const OUT = fileURLToPath(new URL("../out/", import.meta.url));
mkdirSync(`${OUT}pages`, { recursive: true });

type CallLog = {
  step: string; url: string; content: "main" | "full"; ok: boolean; ms: number;
  chars?: number; trace?: string | null; origin_status?: string | null; final_url?: string | null;
  cache?: string | null; retrieved_at?: string | null; checksum?: string | null;
  ratelimit_remaining?: string | null; error?: string;
};
const calls: CallLog[] = [];

// One /extract/markdown call, with timing and provenance headers kept.
async function read(step: string, url: string, content: "main" | "full") {
  const t0 = Date.now();
  try {
    const { data, response } = await client.extract
      .markdown({ url, content, metadata: true, nocache: true })
      .withResponse();
    const h = (k: string) => response.headers.get(k);
    const log: CallLog = {
      step, url, content, ok: true, ms: Date.now() - t0, chars: data.content.length,
      trace: h("x-trace-id"), origin_status: h("x-tabstack-origin-status"), final_url: h("x-tabstack-final-url"),
      cache: h("x-tabstack-cache"), retrieved_at: h("x-tabstack-retrieved-at"), checksum: h("x-tabstack-checksum"),
      ratelimit_remaining: h("x-ratelimit-remaining"),
    };
    calls.push(log);
    return { data, log };
  } catch (err) {
    const e = err as APIError;
    const log: CallLog = {
      step, url, content, ok: false, ms: Date.now() - t0,
      trace: (e.headers as any)?.get?.("x-trace-id") ?? null,
      error: `${e.constructor?.name} ${e.status ?? ""} ${e.message}`.trim(),
    };
    calls.push(log);
    console.error(`  FAIL ${step} ${url}: ${log.error}`);
    return { data: null, log };
  }
}

// Run fn over items with a small worker pool.
async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

// ---------- Discovery (the part Tabstack does not do) ----------

const HOST = new URL(INDEX_URL).host;
const LOCALE_PATH = new URL(INDEX_URL).pathname.replace(/\/$/, ""); // e.g. /hc/en-us

// Pull markdown links, force https (content: 'full' can return site links as http://),
// drop fragments, keep only this help center's locale.
function links(markdown: string): string[] {
  const found = new Set<string>();
  for (const m of markdown.matchAll(/\]\((https?:\/\/[^)\s]+)/g)) {
    try {
      const u = new URL(m[1]);
      if (u.host !== HOST) continue;
      u.protocol = "https:";
      u.hash = "";
      if (!u.pathname.startsWith(LOCALE_PATH + "/")) continue;
      found.add(u.toString());
    } catch { /* malformed link in page text */ }
  }
  return [...found];
}
const isCategory = (u: string) => new URL(u).pathname.includes("/categories/");
const isSection = (u: string) => new URL(u).pathname.includes("/sections/");
// Article id is the numeric prefix; the slug can change, the id does not.
const articleId = (u: string) => new URL(u).pathname.match(/\/articles\/(\d+)/)?.[1];

async function discover() {
  const index = await read("discover:index", INDEX_URL, "full");
  if (!index.data) throw new Error("index page could not be read");
  const indexLinks = links(index.data.content);
  const categories = indexLinks.filter(isCategory);
  console.log(`index: ${categories.length} categories`);

  // Article URLs, keyed by id, in discovery order, with where we found them.
  const articles = new Map<string, { url: string; found_on: string }>();
  const addArticles = (from: string, urls: string[]) => {
    for (const u of urls) {
      const id = articleId(u);
      if (id && !articles.has(id)) articles.set(id, { url: new URL(u).origin + new URL(u).pathname, found_on: from });
    }
  };
  addArticles(INDEX_URL, indexLinks);

  const catPages = await pool(categories, CONCURRENCY, (u) => read("discover:category", u, "full"));
  const sections = new Set<string>();
  catPages.forEach((p, k) => {
    if (!p.data) return;
    const ls = links(p.data.content);
    ls.filter(isSection).forEach((s) => sections.add(new URL(s).origin + new URL(s).pathname));
    addArticles(categories[k], ls);
  });
  console.log(`categories: ${sections.size} sections`);

  // Section pages paginate (?page=2, ?page=3). Follow up to MAX_SECTION_PAGES.
  const sectionList = [...sections];
  await pool(sectionList, CONCURRENCY, async (s) => {
    for (let page = 1; page <= MAX_SECTION_PAGES; page++) {
      const url = page === 1 ? s : `${s}?page=${page}`;
      const p = await read("discover:section", url, "full");
      if (!p.data) return;
      const ls = links(p.data.content);
      addArticles(url, ls);
      const hasNext = ls.some((l) => isSection(l) && new URL(l).searchParams.get("page") === String(page + 1));
      if (!hasNext) return;
    }
  });
  console.log(`sections: ${articles.size} distinct articles discovered`);
  return { articles: [...articles.values()], categories, sections: sectionList };
}

// Pick ARTICLE_TARGET articles spread across where they were found (round robin by source page),
// so the import is not 25 articles from one section.
function pick<T extends { found_on: string }>(all: T[], n: number): T[] {
  const bySource = new Map<string, T[]>();
  for (const a of all) {
    const key = a.found_on.replace(/\?page=\d+$/, "");
    if (!bySource.has(key)) bySource.set(key, []);
    bySource.get(key)!.push(a);
  }
  const queues = [...bySource.values()];
  const out: T[] = [];
  while (out.length < n && queues.some((q) => q.length)) {
    for (const q of queues) { const a = q.shift(); if (a && out.length < n) out.push(a); }
  }
  return out;
}

// ---------- Chunking ----------

type Chunk = {
  id: string; source_url: string; source_type: "article" | "pdf"; title: string;
  heading_path: string[]; page?: number; text: string;
  retrieved_at: string | null; checksum: string | null; trace_id: string | null;
};

// A heading is a markdown ATX heading, or a line that is only bold text (Zendesk articles use
// **Question?** paragraphs as sub-headings).
function headingOf(line: string): { level: number; text: string } | null {
  const atx = line.match(/^(#{1,6})\s+(.*?)\s*#*$/);
  if (atx) return { level: atx[1].length, text: atx[2].replace(/\*\*/g, "").trim() };
  const bold = line.match(/^\*\*([^*].*?)\*\*\s*$/);
  if (bold) return { level: 4, text: bold[1] };
  return null;
}

function chunkMarkdown(md: string, base: Omit<Chunk, "id" | "heading_path" | "text" | "page">): Chunk[] {
  const chunks: Chunk[] = [];
  const path: { level: number; text: string }[] = [];
  let buf: string[] = [];
  let page: number | undefined;
  let chunkPage: number | undefined;
  const flush = () => {
    const text = buf.join("\n").trim();
    buf = [];
    if (!text) return;
    // Split oversize blocks on paragraph boundaries.
    const parts: string[] = [];
    let cur = "";
    for (const para of text.split(/\n{2,}/)) {
      if (cur && cur.length + para.length + 2 > CHUNK_MAX_CHARS) { parts.push(cur); cur = ""; }
      cur = cur ? `${cur}\n\n${para}` : para;
    }
    if (cur) parts.push(cur);
    for (const p of parts) {
      chunks.push({
        ...base, id: `${articleId(base.source_url) ?? "pdf"}-${chunks.length}`,
        heading_path: path.map((h) => h.text), ...(chunkPage ? { page: chunkPage } : {}), text: p,
      });
    }
    chunkPage = page;
  };
  for (const line of md.split("\n")) {
    const pm = line.match(/^<!--\s*PAGE\s+(\d+)\s*-->/);
    if (pm) { page = Number(pm[1]); if (!buf.join("").trim()) chunkPage = page; continue; }
    const h = headingOf(line.trim());
    if (h) {
      flush();
      while (path.length && path[path.length - 1].level >= h.level) path.pop();
      path.push(h);
      chunkPage = page;
      continue;
    }
    if (!buf.length) chunkPage = page;
    buf.push(line);
  }
  flush();
  return chunks;
}

// ---------- Main ----------

const started = Date.now();
const found = await discover();
const picked = pick(found.articles, ARTICLE_TARGET);
console.log(`picked ${picked.length} articles; reading them and 1 PDF`);

const targets = [
  ...picked.map((a) => ({ url: a.url, type: "article" as const })),
  { url: PDF_URL, type: "pdf" as const },
];
const reads = await pool(targets, CONCURRENCY, (t) => read(`read:${t.type}`, t.url, "main"));

const chunks: Chunk[] = [];
const pages: { url: string; type: string; title: string; chars: number; chunks: number; page_count?: number }[] = [];
reads.forEach((r, k) => {
  const t = targets[k];
  if (!r.data) return;
  const md = r.data.content;
  const title = (r.data.metadata?.title as string) || md.match(/^#\s+(.*)$/m)?.[1] || t.url;
  const slug = t.type === "pdf" ? "pdf" : `${articleId(t.url)}`;
  writeFileSync(`${OUT}pages/${slug}.md`, `<!-- source: ${t.url} -->\n${md}\n`);
  const cs = chunkMarkdown(md, {
    source_url: t.url, source_type: t.type, title,
    retrieved_at: r.log.retrieved_at ?? null, checksum: r.log.checksum ?? null, trace_id: r.log.trace ?? null,
  });
  chunks.push(...cs);
  pages.push({ url: t.url, type: t.type, title, chars: md.length, chunks: cs.length,
    ...(t.type === "pdf" ? { page_count: r.data.metadata?.page_count as number | undefined } : {}) });
});

writeFileSync(`${OUT}chunks.jsonl`, chunks.map((c) => JSON.stringify(c)).join("\n") + "\n");

const ok = calls.filter((c) => c.ok);
const lat = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return { n: s.length, p50: s[Math.floor(s.length / 2)] ?? 0, p95: s[Math.floor(s.length * 0.95)] ?? 0, max: s[s.length - 1] ?? 0 };
};
const report = {
  run_at: new Date(started).toISOString(),
  wall_seconds: Math.round((Date.now() - started) / 100) / 10,
  index: INDEX_URL,
  discovery: {
    categories: found.categories.length, sections: found.sections.length,
    articles_discovered: found.articles.length,
    calls: calls.filter((c) => c.step.startsWith("discover")).length,
  },
  import: { articles_read: pages.filter((p) => p.type === "article").length, pdf_read: pages.some((p) => p.type === "pdf"), chunks: chunks.length },
  calls: { total: calls.length, ok: ok.length, failed: calls.length - ok.length },
  credits_estimated: calls.length * CREDITS_PER_CALL,
  latency_ms: {
    discovery: lat(ok.filter((c) => c.step.startsWith("discover")).map((c) => c.ms)),
    articles: lat(ok.filter((c) => c.step === "read:article").map((c) => c.ms)),
    pdf: lat(ok.filter((c) => c.step === "read:pdf").map((c) => c.ms)),
  },
  cache_states: ok.reduce((m, c) => ((m[c.cache ?? "none"] = (m[c.cache ?? "none"] ?? 0) + 1), m), {} as Record<string, number>),
  final_url_header_present: ok.filter((c) => c.final_url).length,
  pages,
};
writeFileSync(`${OUT}report.json`, JSON.stringify(report, null, 2));
writeFileSync(`${OUT}calls.json`, JSON.stringify(calls, null, 2));
console.log(JSON.stringify({ ...report, pages: undefined }, null, 2));
if (calls.some((c) => !c.ok)) process.exitCode = 1;
