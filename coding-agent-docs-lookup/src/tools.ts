// Two function tools a coding agent can call: docs_lookup (/research, fast)
// and fetch_docs_page (/extract/markdown). The key comes from TABSTACK_API_KEY.
import Tabstack from '@tabstack/sdk';

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.');
  process.exit(1);
}

export const client = new Tabstack();

// ---------- Tool definitions (JSON Schema; OpenAI, Ollama and Anthropic-style
// loops all accept this shape, Anthropic as { name, description, input_schema }).
export const toolDefinitions = [
  {
    type: 'function',
    function: {
      name: 'docs_lookup',
      description:
        'Look up current library or API documentation on the live web and get a short cited answer. ' +
        'Use it when your training data may be stale: the current signature of a function, whether an API ' +
        'is deprecated or removed, which version introduced something, or whether a claim about a package holds. ' +
        'Returns an answer with numbered sources; quote the sources when you rely on them. Takes several seconds.',
      parameters: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description:
              'One specific question, e.g. "What is the current signature of fs.rm in Node.js?" or ' +
              '"Is datetime.utcnow deprecated in Python 3.12?"',
          },
          library: {
            type: 'string',
            description: 'Library, framework or language the question is about, with a version if known.',
          },
        },
        required: ['question'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_docs_page',
      description:
        'Read one documentation page you already have the URL for, as clean markdown. ' +
        'Use it to check exact signatures or examples on an official docs page.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Full https URL of the docs page.' },
        },
        required: ['url'],
      },
    },
  },
] as const;

// ---------- docs_lookup

export type Source = { n: number; title: string; url: string; domain: string };

export type LookupResult = {
  ok: boolean;
  answer: string;
  verdict: 'yes' | 'no' | 'unclear' | null;
  sources: Source[];
  actions: number | null;
  traceId: string | null;
  totalPagesAnalyzed: number | null;
  executedQueries: string[];
  timing: {
    firstEventMs: number | null;
    completeMs: number | null;
    // first time each event name was seen, ms from request start
    events: Record<string, number>;
  };
  error?: string;
};

function buildQuery(question: string, library?: string): string {
  const lib = library ? ` (${library})` : '';
  return (
    `${question}${lib}\n\n` +
    'Answer for a developer writing code today. Prefer the official documentation, changelog or release notes. ' +
    'Give the exact current signature or API name when relevant, the version where it changed, and what to use instead if it is deprecated. ' +
    'Start the answer with one line "VERDICT: yes", "VERDICT: no" or "VERDICT: unclear" when the question is a yes/no question. Keep it under 200 words.'
  );
}

export function parseVerdict(report: string): LookupResult['verdict'] {
  const m = report.match(/VERDICT:\s*\**\s*(yes|no|unclear)\b/i);
  return m ? (m[1].toLowerCase() as 'yes' | 'no' | 'unclear') : null;
}

export async function docsLookup(args: {
  question: string;
  library?: string;
  nocache?: boolean;
}): Promise<LookupResult> {
  const t0 = performance.now();
  const events: Record<string, number> = {};
  let firstEventMs: number | null = null;
  let traceId: string | null = null;
  const result: LookupResult = {
    ok: false,
    answer: '',
    verdict: null,
    sources: [],
    actions: null,
    traceId: null,
    totalPagesAnalyzed: null,
    executedQueries: [],
    timing: { firstEventMs: null, completeMs: null, events },
  };

  try {
    const { data: stream, response } = await client.agent
      .research({ query: buildQuery(args.question, args.library), mode: 'fast', nocache: args.nocache })
      .withResponse();
    traceId = response.headers.get('x-trace-id');

    for await (const event of stream) {
      const ms = Math.round(performance.now() - t0);
      if (firstEventMs === null) firstEventMs = ms;
      if (!(event.event in events)) events[event.event] = ms;

      if (event.event === 'task:trace_context') {
        traceId = traceId ?? event.data.traceId;
      }
      if (event.event === 'error') {
        // The live payload carries message at the top level; the SDK type puts it under error.
        const data = event.data as unknown as { error?: { message?: string }; message?: string };
        result.error = data.error?.message ?? data.message ?? 'research error event with no message';
        break;
      }
      if (event.event === 'complete') {
        const cited = event.data.metadata.citedPages ?? [];
        result.ok = true;
        result.answer = event.data.report;
        result.verdict = parseVerdict(event.data.report);
        result.sources = cited.map((p, i) => ({
          n: i + 1,
          title: p.title ?? '(untitled)',
          url: p.url,
          domain: safeDomain(p.url),
        }));
        result.actions = event.data.usage?.actions ?? null;
        result.totalPagesAnalyzed = event.data.metadata.totalPagesAnalyzed ?? null;
        result.executedQueries = (event.data.metadata.executedQueries ?? []).flat();
        result.timing.completeMs = ms;
      }
    }
    if (!result.ok && !result.error) result.error = 'stream ended without a complete event';
  } catch (err) {
    result.error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  }
  result.traceId = traceId;
  result.timing.firstEventMs = firstEventMs;
  return result;
}

// ---------- fetch_docs_page

export type PageResult = {
  ok: boolean;
  url: string;
  finalUrl: string | null;
  title: string | null;
  markdown: string;
  chars: number;
  truncated: boolean;
  latencyMs: number;
  cache: string | null;
  originStatus: string | null;
  traceId: string | null;
  error?: string;
};

// Some docs pages (nodejs.org/api/fs.html) return 422 "html content has excessive
// nesting depth" at the default effort and succeed at effort "max". Retry once.
export async function fetchDocsPage(args: {
  url: string;
  nocache?: boolean;
  maxChars?: number;
  effort?: 'min' | 'standard' | 'max';
}): Promise<PageResult & { retriedWithMax?: boolean; firstError?: string }> {
  const first = await fetchDocsPageOnce(args);
  if (first.ok || args.effort === 'max' || !/nesting depth/.test(first.error ?? '')) return first;
  const second = await fetchDocsPageOnce({ ...args, effort: 'max' });
  return { ...second, latencyMs: first.latencyMs + second.latencyMs, retriedWithMax: true, firstError: first.error };
}

async function fetchDocsPageOnce(args: {
  url: string;
  nocache?: boolean;
  maxChars?: number;
  effort?: 'min' | 'standard' | 'max';
}): Promise<PageResult> {
  const maxChars = args.maxChars ?? 24_000;
  const t0 = performance.now();
  try {
    const { data, response } = await client.extract
      .markdown({ url: args.url, metadata: true, nocache: args.nocache, effort: args.effort })
      .withResponse();
    const content = data.content ?? '';
    const originStatus = response.headers.get('x-tabstack-origin-status');
    // A 404 docs page comes back as HTTP 200 with the site's "Page not found" markdown.
    // Treat an origin status of 400+ as a failed fetch so the agent does not read it as docs.
    const originFailed = originStatus !== null && Number(originStatus) >= 400;
    return {
      ok: content.trim().length > 0 && !originFailed,
      ...(originFailed ? { error: `origin returned ${originStatus}` } : {}),
      url: args.url,
      finalUrl: response.headers.get('x-tabstack-final-url'),
      title: (data.metadata as { title?: string } | undefined)?.title ?? null,
      markdown: content.slice(0, maxChars),
      chars: content.length,
      truncated: content.length > maxChars,
      latencyMs: Math.round(performance.now() - t0),
      cache: response.headers.get('x-tabstack-cache'),
      originStatus,
      traceId: response.headers.get('x-trace-id'),
    };
  } catch (err) {
    const e = err as { status?: number; headers?: Headers; message?: string; name?: string };
    return {
      ok: false,
      url: args.url,
      finalUrl: null,
      title: null,
      markdown: '',
      chars: 0,
      truncated: false,
      latencyMs: Math.round(performance.now() - t0),
      cache: null,
      originStatus: null,
      traceId: e.headers?.get?.('x-trace-id') ?? null,
      error: `${e.name ?? 'Error'} ${e.status ?? ''}: ${e.message ?? String(err)}`,
    };
  }
}

// ---------- dispatcher the agent loop calls

export async function callTool(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === 'docs_lookup') {
    const r = await docsLookup({ question: String(args.question ?? ''), library: args.library as string | undefined });
    if (!r.ok) return JSON.stringify({ error: r.error, traceId: r.traceId });
    return JSON.stringify({
      verdict: r.verdict,
      answer: r.answer,
      sources: r.sources.map((s) => `[${s.n}] ${s.title} - ${s.url}`),
    });
  }
  if (name === 'fetch_docs_page') {
    const r = await fetchDocsPage({ url: String(args.url ?? ''), maxChars: 12_000 });
    if (!r.ok) return JSON.stringify({ error: r.error ?? 'empty page', traceId: r.traceId });
    return JSON.stringify({ url: r.finalUrl ?? r.url, title: r.title, truncated: r.truncated, markdown: r.markdown });
  }
  return JSON.stringify({ error: `unknown tool ${name}` });
}

function safeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
