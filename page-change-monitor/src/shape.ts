// Output shape of one extraction: every leaf path with its JSON type.
// `items[].price_usd:number` and `items[].price_usd:null` are both kept, so a field
// that flips between a value and null shows up as a type change.

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

export function shapeOf(v: unknown, path = '$', out = new Set<string>()): Set<string> {
  const t = typeOf(v);
  if (t === 'array') {
    out.add(`${path}:array`);
    for (const item of v as unknown[]) shapeOf(item, `${path}[]`, out);
  } else if (t === 'object') {
    for (const [k, child] of Object.entries(v as Record<string, unknown>)) shapeOf(child, `${path}.${k}`, out);
  } else {
    out.add(`${path}:${t}`);
  }
  return out;
}

export interface ShapeCompare {
  pathsSame: boolean; // same field names, ignoring null vs value
  typesSame: boolean; // same path:type pairs
  pathsAdded: string[];
  pathsRemoved: string[];
  typesAdded: string[];
  typesRemoved: string[];
}

const pathsOnly = (s: Set<string>) => new Set([...s].map((p) => p.replace(/:[a-z]+$/, '')));

export function compareShapes(prev: string[], cur: string[]): ShapeCompare {
  const a = new Set(prev);
  const b = new Set(cur);
  const pa = pathsOnly(a);
  const pb = pathsOnly(b);
  const minus = (x: Set<string>, y: Set<string>) => [...x].filter((e) => !y.has(e)).sort();
  const pathsAdded = minus(pb, pa);
  const pathsRemoved = minus(pa, pb);
  const typesAdded = minus(b, a);
  const typesRemoved = minus(a, b);
  return {
    pathsSame: pathsAdded.length === 0 && pathsRemoved.length === 0,
    typesSame: typesAdded.length === 0 && typesRemoved.length === 0,
    pathsAdded,
    pathsRemoved,
    typesAdded,
    typesRemoved,
  };
}
