// The two web calls the local model gets as tools.
// web_research -> /research (fast), read_url -> /extract/markdown.
import Tabstack from "@tabstack/sdk";

// The SDK reads TABSTACK_API_KEY from the environment.
if (!process.env.TABSTACK_API_KEY) {
  console.error("Set TABSTACK_API_KEY first.");
  process.exit(1);
}

export const client = new Tabstack();

export type Source = { url: string; title: string | null; claims: string[] };

export type ResearchResult = {
  report: string;
  sources: Source[];
  ms: number;
  firstEventMs: number | null;
  actions: number | null; // billable actions from the complete event
  traceId: string | null;
  mode: string;
};

/** Run one /research call and return the report, cited pages, timing and usage. */
export async function webResearch(
  question: string,
  opts: { mode?: "fast" | "balanced"; nocache?: boolean } = {},
): Promise<ResearchResult> {
  const mode = opts.mode ?? "fast";
  const t0 = performance.now();
  let firstEventMs: number | null = null;
  let traceId: string | null = null;

  const stream = await client.agent.research({
    query: question,
    mode,
    ...(opts.nocache ? { nocache: true } : {}),
  });

  for await (const event of stream) {
    if (firstEventMs === null) firstEventMs = performance.now() - t0;

    switch (event.event) {
      case "task:trace_context":
        traceId = event.data.traceId;
        break;
      case "error":
        throw new Error(
          `research error: ${researchErrorMessage(event.data)} (trace ${traceId})`,
        );
      case "complete": {
        const cited = event.data.metadata.citedPages ?? [];
        return {
          report: event.data.report,
          sources: cited.map((p) => ({
            url: p.url,
            title: p.title ?? null,
            claims: p.claims ?? [],
          })),
          ms: performance.now() - t0,
          firstEventMs,
          actions: event.data.usage?.actions ?? null,
          traceId,
          mode,
        };
      }
    }
  }
  throw new Error(`research stream ended before the complete event (trace ${traceId})`);
}

export type PageResult = {
  url: string;
  finalUrl: string | null;
  title: string | null;
  content: string;
  ms: number;
  cache: string | null;
  traceId: string | null;
};

/** Read one URL as markdown. */
export async function readUrl(
  url: string,
  opts: { effort?: "min" | "standard" | "max"; nocache?: boolean } = {},
): Promise<PageResult> {
  const t0 = performance.now();
  const { data, response } = await client.extract
    .markdown({
      url,
      metadata: true,
      ...(opts.effort ? { effort: opts.effort } : {}),
      ...(opts.nocache ? { nocache: true } : {}),
    })
    .withResponse();
  const meta = (data.metadata ?? {}) as Record<string, unknown>;
  return {
    url: data.url,
    finalUrl: response.headers.get("x-tabstack-final-url"),
    title: typeof meta.title === "string" ? meta.title : null,
    content: data.content,
    ms: performance.now() - t0,
    cache: response.headers.get("x-tabstack-cache"),
    traceId: response.headers.get("x-trace-id"),
  };
}

/** Number the sources so the model can cite them as [1], [2]. */
export function formatSources(sources: Source[]): string {
  return sources.map((s, i) => `[${i + 1}] ${s.title ?? "(untitled)"} - ${s.url}`).join("\n");
}

// The live research error payload carries message at the top level; the SDK type puts it under error.
function researchErrorMessage(data: unknown): string {
  const d = data as { error?: { message?: string }; message?: string };
  return d.error?.message ?? d.message ?? JSON.stringify(data);
}
