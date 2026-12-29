// Read-only fare lookup through /extract/json instead of /automate: the search state goes in the URL, the schema says what comes
// back. One call, one action, no clicking through date pickers.
import Tabstack from '@tabstack/sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.');
  process.exit(1);
}

const client = new Tabstack();
const ISO = new Date(Date.now() + 28 * 24 * 3600 * 1000).toISOString().slice(0, 10);

const options = {
  type: 'object',
  properties: {
    route: { type: 'string', description: 'Origin and destination as shown on the page' },
    date: { type: 'string', description: 'Travel date as shown on the page' },
    options: {
      type: 'array',
      description: 'The three cheapest options listed, cheapest first',
      items: {
        type: 'object',
        properties: {
          carrier: { type: 'string', description: 'Airline or train type' },
          depart: { type: 'string' },
          arrive: { type: 'string' },
          stops: { type: 'string', description: 'Stops or changes, e.g. "Nonstop", "1 stop", "0 changes"' },
          price: { type: 'string', description: 'Price with currency, or "not shown"' },
        },
        required: ['carrier', 'depart', 'arrive', 'stops', 'price'],
      },
    },
  },
  required: ['route', 'date', 'options'],
};

const targets = [
  {
    id: 'google-flights-extract',
    url: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights to JFK from SFO on ${ISO} one way economy`)}&hl=en&curr=USD`,
  },
];

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = join(import.meta.dirname, '..', 'runs', `${stamp}-fares`);
mkdirSync(outDir, { recursive: true });

const results = [];
for (const t of targets) {
  const t0 = Date.now();
  console.log(`\n=== ${t.id}\n  ${t.url}`);
  try {
    const { data, response } = await client.extract
      .json({ url: t.url, json_schema: options, effort: 'max', nocache: true })
      .withResponse();
    const ms = Date.now() - t0;
    const r = {
      id: t.id,
      ok: true,
      ms,
      traceId: response.headers.get('x-trace-id'),
      originStatus: response.headers.get('x-tabstack-origin-status'),
      finalUrl: response.headers.get('x-tabstack-final-url'),
      data,
    };
    results.push(r);
    console.log(`  ${ms} ms, origin ${r.originStatus}, trace ${r.traceId}`);
    if (!((data as any)?.options?.length)) {
      // The page can render without results (a consent page, a slow results list). Report it instead of passing silently.
      r.ok = false;
      console.log('  no fare options returned; check finalUrl and try again');
    }
    console.log(JSON.stringify(data, null, 2).slice(0, 1200));
  } catch (e: any) {
    const r = { id: t.id, ok: false, ms: Date.now() - t0, error: `${e?.status ?? ''} ${e?.message ?? e}` };
    results.push(r);
    console.log(`  error: ${r.error}`);
  }
}
writeFileSync(join(outDir, 'fares.json'), JSON.stringify(results, null, 2));
console.log(`\nRun folder: runs/${stamp}-fares`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
