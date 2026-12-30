// One monitoring run: read every target with extract.json (nocache), store a snapshot,
// diff against the last good snapshot, and write the run's diff feed.
//   npm start                          all targets
//   npm start -- hn-front books-control  only these ids
//   npm start -- --no-gate             always call extract.json, even when the page's markdown is unchanged
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { KINDS } from './schemas.js';
import { TARGETS, type Target } from './targets.js';
import { readPage, markdownHash, type ReadResult } from './tabstack.js';
import { shapeOf, compareShapes, type ShapeCompare } from './shape.js';
import { diffLists, type ListDiff } from './diff.js';

const CONCURRENCY = 4;
const ALERT_AFTER = 3; // runs in a row without a good read of a page
const runId = new Date().toISOString().replace(/[:.]/g, '-').replace(/-\d{3}Z$/, 'Z');
const args = process.argv.slice(2);
const GATE = !args.includes('--no-gate');
const only = args.filter((a) => !a.startsWith('--'));
const targets = only.length ? TARGETS.filter((t) => only.includes(t.id)) : TARGETS;

for (const d of ['state/latest', `state/snapshots/${runId}`, 'runs']) mkdirSync(d, { recursive: true });

interface Snapshot {
  id: string;
  url: string;
  runId: string;
  effort: string;
  ms: number;
  provenance: ReadResult['provenance'];
  data: Record<string, unknown>;
  shape: string[];
  mdHash?: string;
}

interface TargetResult {
  id: string;
  url: string;
  effort: string;
  ms: number;
  status: 'good' | 'unchanged-md' | 'empty' | 'origin-error' | 'offsite' | 'api-error';
  items: number | null;
  provenance: ReadResult['provenance'];
  error?: ReadResult['error'];
  previousRun?: string;
  sameChecksum?: boolean;
  itemCountPrev?: number;
  shape?: ShapeCompare;
  diff?: ListDiff;
  mdSame?: boolean;
  mdMs?: number;
  note?: string;
}

function loadLatest(id: string): Snapshot | undefined {
  const f = `state/latest/${id}.json`;
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Snapshot) : undefined;
}

async function monitor(t: Target): Promise<TargetResult> {
  const spec = t.spec ?? KINDS[t.kind];
  const prev = loadLatest(t.id);
  const md = t.noGate ? undefined : await markdownHash(t.url, t.effort === 'max' ? 'standard' : t.effort);
  const mdSame = md?.hash && prev?.mdHash ? md.hash === prev.mdHash : undefined;
  if (GATE && mdSame) {
    return { id: t.id, url: t.url, effort: t.effort, ms: md!.ms, provenance: { traceId: md!.traceId }, status: 'unchanged-md', items: null, mdSame, mdMs: md!.ms, previousRun: prev!.runId, note: 'markdown hash unchanged; extract.json skipped' };
  }
  const r = await readPage(t.url, spec.schema, t.effort);
  const base = { id: t.id, url: t.url, effort: t.effort, ms: r.ms, provenance: r.provenance, mdSame, mdMs: md?.ms };
  if (!r.ok || !r.data) return { ...base, status: 'api-error', items: null, error: r.error };

  const list = r.data[spec.arrayField];
  const items = Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
  const os = r.provenance.originStatus;
  const shape = [...shapeOf(r.data)].sort();
  const snap: Snapshot = { id: t.id, url: t.url, runId, effort: t.effort, ms: r.ms, provenance: r.provenance, data: r.data, shape, mdHash: md?.hash };
  writeFileSync(`state/snapshots/${runId}/${t.id}.json`, JSON.stringify(snap, null, 2));

  // A blocked or empty read never replaces the last good snapshot, so it can never
  // turn into an "everything was removed" diff.
  if (os !== undefined && (os < 200 || os > 299)) {
    return { ...base, status: 'origin-error', items: items.length, note: `origin answered ${os}; snapshot kept, no diff` };
  }
  // A 200 from a different host (a bot-check or archive page) is not the page we asked for.
  const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
  const fu = r.provenance.finalUrl;
  if (fu && host(fu) !== host(t.url)) {
    return { ...base, status: 'offsite', items: items.length, note: `served from ${fu}; snapshot kept, no diff` };
  }
  if (items.length === 0) return { ...base, status: 'empty', items: 0, note: 'empty list with a 2xx origin; snapshot kept, no diff' };

  const res: TargetResult = { ...base, status: 'good', items: items.length };
  if (prev) {
    const prevItems = (prev.data[spec.arrayField] as Record<string, unknown>[]) ?? [];
    res.previousRun = prev.runId;
    res.itemCountPrev = prevItems.length;
    res.sameChecksum = !!prev.provenance.checksum && prev.provenance.checksum === r.provenance.checksum;
    res.shape = compareShapes(prev.shape, shape);
    res.diff = diffLists(prevItems, items, t.keyFields ?? spec.keyFields, t.ignoreFields);
  } else {
    res.note = 'first good snapshot; baseline stored';
  }
  writeFileSync(`state/latest/${t.id}.json`, JSON.stringify(snap, null, 2));
  return res;
}

// Small worker pool (4 at a time). Out of credits (402) or a refused key (401) fails every later
// page too, so the pool stops taking pages and the stored snapshots stay as they are.
const results: TargetResult[] = [];
const queue = [...targets];
let stopped = '';
await Promise.all(
  Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const result = await monitor(t);
      results.push(result);
      if (result.error?.status === 401 || result.error?.status === 402) {
        stopped ||= `ALERT run stopped at ${t.id}, the rest was not checked: ${result.error.message}`;
        queue.length = 0;
      }
    }
  }),
);
results.sort((a, b) => targets.findIndex((t) => t.id === a.id) - targets.findIndex((t) => t.id === b.id));

const feed = results
  .filter((r) => r.diff && (r.diff.added.length || r.diff.removed.length || r.diff.changed.length))
  .map((r) => ({
    id: r.id,
    url: r.url,
    retrievedAt: r.provenance.retrievedAt,
    previousRun: r.previousRun,
    sameChecksum: r.sameChecksum,
    added: r.diff!.added,
    removed: r.diff!.removed,
    changed: r.diff!.changed,
  }));

// Count runs in a row without a good read, so a feed that went stale does not look like a quiet one.
const missesFile = 'state/misses.json';
const misses: Record<string, number> = existsSync(missesFile) ? JSON.parse(readFileSync(missesFile, 'utf8')) : {};
for (const r of results) {
  if (r.error?.status === 401 || r.error?.status === 402) continue; // the account, not the page
  misses[r.id] = r.status === 'good' || r.status === 'unchanged-md' ? 0 : (misses[r.id] ?? 0) + 1;
}
writeFileSync(missesFile, JSON.stringify(misses, null, 2));

writeFileSync(`runs/${runId}.json`, JSON.stringify({ runId, targets: results }, null, 2));
writeFileSync(`runs/${runId}.diff.json`, JSON.stringify({ runId, changes: feed }, null, 2));

const pad = (s: unknown, n: number) => String(s ?? '').padEnd(n);
console.log(`run ${runId}  (${results.length} targets, extract.json nocache${GATE ? ', markdown gate on' : ''})`);
console.log(pad('target', 27) + pad('status', 13) + pad('items', 8) + pad('ms', 7) + pad('origin', 7) + pad('cache', 8) + pad('shape', 12) + pad('md', 6) + 'diff (+ / - / ~)');
for (const r of results) {
  const shape = r.shape ? (r.shape.typesSame ? 'same' : r.shape.pathsSame ? 'types-diff' : 'paths-diff') : '-';
  const d = r.diff ? `${r.diff.added.length} / ${r.diff.removed.length} / ${r.diff.changed.length}${r.sameChecksum ? ' (same checksum)' : ''}` : (r.note ?? r.error?.message ?? '');
  const items = r.itemCountPrev !== undefined ? `${r.itemCountPrev}->${r.items}` : r.items;
  console.log(pad(r.id, 27) + pad(r.status, 13) + pad(items, 8) + pad(r.ms, 7) + pad(r.provenance.originStatus, 7) + pad(r.provenance.cache, 8) + pad(shape, 12) + pad(r.mdSame === undefined ? '-' : r.mdSame ? 'same' : 'new', 6) + d);
}
console.log(`\nwrote runs/${runId}.json and runs/${runId}.diff.json (${feed.length} pages changed)`);
for (const r of results) {
  if (misses[r.id] >= ALERT_AFTER) console.error(`ALERT ${r.id}: no good read in ${misses[r.id]} runs; its snapshot is getting old`);
}
if (stopped) console.error(stopped);
// Exit 1 when the run was stopped, or when no page was read at all (every target failed or was blocked).
const readOk = results.some((r) => r.status === 'good' || r.status === 'unchanged-md');
process.exit(readOk && !stopped ? 0 : 1);
