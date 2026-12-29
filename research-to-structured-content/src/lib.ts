// Shared helpers: one client, timed calls with provenance headers, a run log.
import Tabstack from '@tabstack/sdk';
import { writeFileSync, mkdirSync } from 'node:fs';

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.');
  process.exit(1);
}

export const client = new Tabstack(); // reads TABSTACK_API_KEY from the environment

export type CallRecord = {
  label: string;
  endpoint: string;
  ms: number;
  ok: boolean;
  status?: number;
  traceId?: string | null;
  cache?: string | null;
  finalUrl?: string | null;
  originStatus?: string | null;
  retrievedAt?: string | null;
  usageActions?: number | null;
  error?: string;
};

export const runLog: CallRecord[] = [];

function hdr(h: Headers, k: string) { return h.get(k); }

/** generate.json with timing and provenance headers. Returns data or throws after logging. */
export async function generateJson(label: string, body: Parameters<typeof client.generate.json>[0]) {
  const t0 = performance.now();
  try {
    const { data, response } = await client.generate.json(body).withResponse();
    const h = response.headers;
    runLog.push({ label, endpoint: '/generate/json', ms: Math.round(performance.now() - t0), ok: true, status: response.status,
      traceId: hdr(h, 'x-trace-id'), cache: hdr(h, 'x-tabstack-cache'), finalUrl: hdr(h, 'x-tabstack-final-url'),
      originStatus: hdr(h, 'x-tabstack-origin-status'), retrievedAt: hdr(h, 'x-tabstack-retrieved-at') });
    return data as Record<string, any>;
  } catch (err: any) {
    runLog.push({ label, endpoint: '/generate/json', ms: Math.round(performance.now() - t0), ok: false, status: err?.status,
      traceId: err?.headers?.get?.('x-trace-id') ?? null, error: String(err?.message ?? err).slice(0, 400) });
    throw err;
  }
}

export async function extractMarkdown(label: string, url: string) {
  const t0 = performance.now();
  const { data, response } = await client.extract.markdown({ url }).withResponse();
  const h = response.headers;
  runLog.push({ label, endpoint: '/extract/markdown', ms: Math.round(performance.now() - t0), ok: true, status: response.status,
    traceId: hdr(h, 'x-trace-id'), cache: hdr(h, 'x-tabstack-cache'), finalUrl: hdr(h, 'x-tabstack-final-url') });
  return data.content ?? '';
}

/** research stream: returns the complete payload, logs events count, latency, usage. */
export async function research(label: string, query: string, mode: 'fast' | 'balanced' = 'fast') {
  const t0 = performance.now();
  let traceId: string | null = null;
  let complete: any = null;
  let errorEvt: any = null;
  const counts: Record<string, number> = {};
  const stream = await client.agent.research({ query, mode });
  for await (const ev of stream) {
    counts[ev.event] = (counts[ev.event] ?? 0) + 1;
    if (ev.event === 'task:trace_context') traceId = (ev.data as any).traceId ?? null;
    if (ev.event === 'complete') complete = ev.data;
    if (ev.event === 'error') errorEvt = ev.data;
  }
  const ms = Math.round(performance.now() - t0);
  runLog.push({ label, endpoint: `/research (${mode})`, ms, ok: !!complete && !errorEvt, traceId,
    usageActions: complete?.usage?.actions ?? null, error: errorEvt ? JSON.stringify(errorEvt).slice(0, 400) : undefined });
  return { complete, errorEvt, counts, ms, traceId };
}

export function writeJson(path: string, obj: unknown) {
  mkdirSync(path.replace(/\/[^/]+$/, ''), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, 2) + '\n');
}

/** Minimal JSON Schema check for the subset these schemas use: type, required, enum, items, properties, minItems, maxItems, additionalProperties:false. */
export function validate(schema: any, value: any, path = '$'): string[] {
  const errs: string[] = [];
  const t = schema.type;
  const typeOf = (v: any) => (Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v);
  const actual = typeOf(value);
  const okType = !t || t === actual || (t === 'number' && actual === 'integer') || (Array.isArray(t) && t.includes(actual));
  if (!okType) { errs.push(`${path}: expected ${t}, got ${actual}`); return errs; }
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${path}: ${JSON.stringify(value)} not in enum`);
  if (actual === 'array') {
    if (schema.minItems != null && value.length < schema.minItems) errs.push(`${path}: ${value.length} items < minItems ${schema.minItems}`);
    if (schema.maxItems != null && value.length > schema.maxItems) errs.push(`${path}: ${value.length} items > maxItems ${schema.maxItems}`);
    if (schema.items) value.forEach((v: any, i: number) => errs.push(...validate(schema.items, v, `${path}[${i}]`)));
  }
  if (actual === 'object') {
    for (const r of schema.required ?? []) if (!(r in value)) errs.push(`${path}: missing required ${r}`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) errs.push(...validate(schema.properties[k], v, `${path}.${k}`));
      else if (schema.additionalProperties === false) errs.push(`${path}: extra key ${k}`);
    }
  }
  return errs;
}

/** Normalize page markdown and quotes for a verbatim check: links to their text, footnote markers, dashes, quotes, emphasis, whitespace. */
export const norm = (s: string) => s
  .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, '$1') // [text](url "title") -> text
  .replace(/\[\d+\]/g, '')                                     // [12] footnote markers
  .replace(/\\([#_*\[\]()])/g, '$1')                            // markdown escapes
  .replace(/[\u2014\u2013]|--/g, '-')
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
  .replace(/[*_`#>]/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();
