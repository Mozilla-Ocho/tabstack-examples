import { createHash } from 'node:crypto';
import Tabstack from '@tabstack/sdk';

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.');
  process.exit(1);
}

export const client = new Tabstack(); // reads TABSTACK_API_KEY from the environment

export interface Provenance {
  finalUrl?: string;
  originStatus?: number;
  retrievedAt?: string;
  checksum?: string;
  cache?: string;
  age?: string;
  traceId?: string;
}

export interface RateLimit {
  limit?: number;
  remaining?: number;
  reset?: number;
}

export interface ReadResult {
  ok: boolean; // HTTP call succeeded
  ms: number;
  data?: Record<string, unknown>;
  provenance: Provenance;
  rateLimit: RateLimit;
  error?: { status?: number; name: string; message: string };
}

function provenanceFrom(h: Headers | undefined): Provenance {
  const get = (n: string) => h?.get(n) ?? undefined;
  const status = get('x-tabstack-origin-status');
  return {
    finalUrl: get('x-tabstack-final-url'),
    originStatus: status ? Number(status) : undefined,
    retrievedAt: get('x-tabstack-retrieved-at'),
    checksum: get('x-tabstack-checksum'),
    cache: get('x-tabstack-cache'),
    age: get('age'),
    traceId: get('x-trace-id'),
  };
}

function rateLimitFrom(h: Headers | undefined): RateLimit {
  const num = (n: string) => {
    const v = h?.get(n);
    return v == null ? undefined : Number(v);
  };
  return { limit: num('x-ratelimit-limit'), remaining: num('x-ratelimit-remaining'), reset: num('x-ratelimit-reset') };
}

export async function readPage(
  url: string,
  json_schema: Record<string, unknown>,
  effort: 'min' | 'standard' | 'max',
): Promise<ReadResult> {
  const t0 = performance.now();
  try {
    const { data, response } = await client.extract
      .json({ url, json_schema, effort, nocache: true })
      .withResponse();
    return {
      ok: true,
      ms: Math.round(performance.now() - t0),
      data: data as Record<string, unknown>,
      provenance: provenanceFrom(response.headers),
      rateLimit: rateLimitFrom(response.headers),
    };
  } catch (err) {
    const e = err as { status?: number; name?: string; message?: string; headers?: Headers };
    return {
      ok: false,
      ms: Math.round(performance.now() - t0),
      provenance: provenanceFrom(e.headers),
      rateLimit: rateLimitFrom(e.headers),
      error: { status: e.status, name: e.name ?? 'Error', message: (e.message ?? String(err)).slice(0, 400) },
    };
  }
}

// Cheap change gate: hash of the page's markdown (10 credits, about 1 s). On the pages tested,
// the markdown was byte-identical across reads even where extract.json output drifted.
export async function markdownHash(url: string, effort: 'min' | 'standard' | 'max'): Promise<{ hash?: string; ms: number; traceId?: string; error?: string }> {
  const t0 = performance.now();
  try {
    const { data, response } = await client.extract.markdown({ url, effort, nocache: true }).withResponse();
    return {
      hash: createHash('sha256').update(data.content ?? '').digest('hex'),
      ms: Math.round(performance.now() - t0),
      traceId: response.headers.get('x-trace-id') ?? undefined,
    };
  } catch (err) {
    return { ms: Math.round(performance.now() - t0), error: String((err as Error).message ?? err).slice(0, 200) };
  }
}
