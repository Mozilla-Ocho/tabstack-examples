// Keyed diff of one list between two snapshots.

type Item = Record<string, unknown>;

export interface FieldChange {
  key: string;
  field: string;
  from: unknown;
  to: unknown;
}

export interface ListDiff {
  added: Item[];
  removed: Item[];
  changed: FieldChange[];
  unchanged: number;
}

const norm = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : v);

export function keyItems(items: Item[], keyFields: string[]): Map<string, Item> {
  const m = new Map<string, Item>();
  for (const it of items) {
    // First key field with a value wins (for listings: url, else title).
    const parts = keyFields.length > 1 && keyFields.includes('url') && keyFields.includes('title')
      ? [it.url ?? it.title]
      : keyFields.map((f) => it[f]);
    let k = parts.map((p) => String(norm(p) ?? '')).join(' | ');
    let n = 2;
    while (m.has(k)) k = `${parts.map((p) => String(norm(p) ?? '')).join(' | ')} #${n++}`;
    m.set(k, it);
  }
  return m;
}

export function diffLists(prev: Item[], cur: Item[], keyFields: string[], ignore: string[] = []): ListDiff {
  const a = keyItems(prev, keyFields);
  const b = keyItems(cur, keyFields);
  const out: ListDiff = { added: [], removed: [], changed: [], unchanged: 0 };
  for (const [k, it] of b) if (!a.has(k)) out.added.push(it);
  for (const [k, it] of a) if (!b.has(k)) out.removed.push(it);
  for (const [k, cv] of b) {
    const pv = a.get(k);
    if (!pv) continue;
    let same = true;
    for (const f of new Set([...Object.keys(pv), ...Object.keys(cv)])) {
      if (ignore.includes(f)) continue;
      const x = norm(pv[f] ?? null);
      const y = norm(cv[f] ?? null);
      if (x !== y) {
        same = false;
        out.changed.push({ key: k, field: f, from: pv[f] ?? null, to: cv[f] ?? null });
      }
    }
    if (same) out.unchanged++;
  }
  return out;
}
