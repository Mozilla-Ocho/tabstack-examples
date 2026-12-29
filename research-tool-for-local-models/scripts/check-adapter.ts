// Sends Open WebUI's exact request bodies and headers to the adapter and checks the shapes
// Open WebUI reads back. Written to results/adapter.json.
import { writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { startAdapter } from "../src/openwebui-adapter.ts";

const key = randomBytes(16).toString("hex"); // throwaway, this process only
const port = 18788;
const server = await startAdapter(port, key);
const base = `http://localhost:${port}`;

async function post(path: string, body: unknown, ua: string, auth = `Bearer ${key}`) {
  const t0 = performance.now();
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "User-Agent": ua, Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as unknown, ms: performance.now() - t0 };
}

const checks: Record<string, boolean> = {};

// 1. external.py: requests.post(url, json={'query': query, 'count': count})
const search = await post(
  "/search",
  { query: "latest Open WebUI release", count: 3 },
  "Open WebUI (https://github.com/open-webui/open-webui) RAG Bot",
);
const results = search.json as Array<Record<string, unknown>>;
checks.searchIsList = Array.isArray(results);
checks.searchHasResults = Array.isArray(results) && results.length > 0;
checks.searchRespectsCount = Array.isArray(results) && results.length <= 3;
checks.searchShape =
  Array.isArray(results) &&
  results.every((r) => typeof r.link === "string" && typeof r.title === "string" && typeof r.snippet === "string");

// 2. external_web.py: requests.post(url, json={'urls': urls}), batches of 20
const urls = ["https://ollama.com/blog", "https://github.com/open-webui/open-webui/releases", "https://example.invalid/nope"];
const load = await post("/load", { urls }, "Open WebUI (https://github.com/open-webui/open-webui) External Web Loader");
const docs = load.json as Array<Record<string, unknown>>;
checks.loadIsList = Array.isArray(docs);
checks.loadShape =
  Array.isArray(docs) &&
  docs.every((d) => typeof d.page_content === "string" && typeof d.metadata === "object" && d.metadata !== null);
checks.loadSkipsFailures = Array.isArray(docs) && docs.length === 2;

// 3. Wrong key is refused
const denied = await post("/search", { query: "x", count: 1 }, "test", "Bearer wrong");
checks.rejectsWrongKey = denied.status === 401;

server.close();

console.log(`search: ${search.status} in ${Math.round(search.ms)} ms`);
console.log(JSON.stringify(results, null, 2).slice(0, 1500));
console.log(`\nload: ${load.status} in ${Math.round(load.ms)} ms, ${Array.isArray(docs) ? docs.length : 0} docs`);
if (Array.isArray(docs)) {
  for (const d of docs) console.log(`- ${JSON.stringify(d.metadata)} ${String(d.page_content).length} chars`);
}
console.log(`\nchecks: ${JSON.stringify(checks)}`);

const ok = Object.values(checks).every(Boolean);
mkdirSync("results", { recursive: true });
writeFileSync(
  "results/adapter.json",
  JSON.stringify(
    { at: new Date().toISOString(), ok, checks, search: { ms: search.ms, results }, load: { ms: load.ms, docs: Array.isArray(docs) ? docs.map((d) => ({ metadata: d.metadata, chars: String(d.page_content).length })) : docs } },
    null,
    2,
  ),
);
console.log(`adapter: ${ok ? "PASS" : "FAIL"}. Written to results/adapter.json`);
if (!ok) process.exitCode = 1;
