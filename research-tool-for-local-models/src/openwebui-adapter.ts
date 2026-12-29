// A small proxy for Open WebUI: its fixed "External" web search
// and "External" web loader request shapes, answered by Tabstack.
//
//   Admin Panel > Settings > Web Search
//     Web Search Engine: external   URL: http://<host>:8788/search   Key: $ADAPTER_KEY
//     Web Loader Engine: external   URL: http://<host>:8788/load     Key: $ADAPTER_KEY
//
// Shapes come from Open WebUI source (commit 8f8ff29b4c):
//   backend/open_webui/retrieval/web/external.py       POST {query, count} -> [{link, title, snippet}]
//   backend/open_webui/retrieval/loaders/external_web.py POST {urls}       -> [{page_content, metadata}]
import { createServer, type IncomingMessage, type Server } from "node:http";
import { pathToFileURL } from "node:url";
import { webResearch, readUrl, type ResearchResult } from "./tabstack.ts";

export type SearchResult = { link: string; title: string; snippet: string };
export type LoadedDoc = { page_content: string; metadata: Record<string, unknown> };

/** Tabstack has no links-only endpoint, so the list is built from /research cited pages. */
export function toSearchResults(r: ResearchResult, count: number): SearchResult[] {
  const sentences = r.report.split(/(?<=[.!?])\s+/);
  return r.sources.slice(0, count).map((s, i) => {
    const marker = `[${i + 1}]`;
    const fromClaims = s.claims.join(" ");
    const fromReport = sentences.filter((x) => x.includes(marker)).join(" ");
    const snippet = (fromClaims || fromReport || r.report).replace(/\s+/g, " ").slice(0, 500);
    return { link: s.url, title: s.title ?? s.url, snippet };
  });
}

async function loadAll(urls: string[]): Promise<LoadedDoc[]> {
  const settled = await Promise.allSettled(urls.map((u) => readUrl(u)));
  const docs: LoadedDoc[] = [];
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") {
      docs.push({
        page_content: r.value.content,
        metadata: { source: r.value.finalUrl ?? urls[i], title: r.value.title ?? "", tabstack_trace_id: r.value.traceId },
      });
    } else {
      // Open WebUI's loader continues on failure, so skip the URL and log it.
      console.error(`[load] ${urls[i]} failed: ${r.reason instanceof Error ? r.reason.message : r.reason}`);
    }
  });
  return docs;
}

class BadRequest extends Error {}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new BadRequest("invalid JSON");
  }
}

export function startAdapter(port: number, key: string | undefined): Promise<Server> {
  const server = createServer(async (req, res) => {
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    try {
      if (key && req.headers.authorization !== `Bearer ${key}`) return send(401, { error: "unauthorized" });
      if (req.method !== "POST") return send(405, { error: "POST only" });
      const body = await readJson(req);
      const t0 = performance.now();

      if (req.url === "/search") {
        const query = String(body.query ?? "");
        const count = Number(body.count ?? 5);
        const r = await webResearch(query);
        const results = toSearchResults(r, count);
        console.error(`[search] ${Math.round(performance.now() - t0)} ms actions=${r.actions} results=${results.length} trace=${r.traceId}`);
        return send(200, results);
      }
      if (req.url === "/load") {
        const urls = Array.isArray(body.urls) ? body.urls.map(String) : [];
        const docs = await loadAll(urls);
        console.error(`[load] ${Math.round(performance.now() - t0)} ms urls=${urls.length} docs=${docs.length}`);
        return send(200, docs);
      }
      return send(404, { error: "use /search or /load" });
    } catch (err) {
      if (err instanceof BadRequest) return send(400, { error: err.message });
      console.error(`[adapter] ${err instanceof Error ? err.message : String(err)}`);
      return send(502, { error: err instanceof Error ? err.message : String(err) });
    }
  });
  // Without a key, listen on localhost only, so no one else on the network can spend your credits.
  const host = key ? undefined : "127.0.0.1";
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

// Run directly: npm run adapter
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.env.ADAPTER_PORT ?? 8788);
  await startAdapter(port, process.env.ADAPTER_KEY);
  console.error(`Open WebUI adapter on http://localhost:${port} (/search, /load)${process.env.ADAPTER_KEY ? "" : ", no ADAPTER_KEY set: listening on 127.0.0.1 only"}`);
}
