import { pathToFileURL } from 'node:url';

export function pct(values: number[], p: number): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const idx = Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1));
  return v[idx];
}

export function summary(values: number[]) {
  const v = values.filter((x) => Number.isFinite(x));
  return {
    n: v.length,
    min: v.length ? Math.min(...v) : null,
    p50: pct(v, 50),
    p90: pct(v, 90),
    max: v.length ? Math.max(...v) : null,
    mean: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null,
  };
}

export const s = (ms: number | null | undefined) => (ms == null ? 'n/a' : `${(ms / 1000).toFixed(1)}s`);

export function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

// True when this module is the script being run (npm run <script>), false when imported.
export const isMain = (moduleUrl: string) => moduleUrl === pathToFileURL(process.argv[1] ?? '').href;
