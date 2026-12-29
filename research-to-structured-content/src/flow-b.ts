// Flow B: URL -> /generate/json -> content brief JSON; quotes checked against /extract/markdown of the same URL.
import { client, generateJson, validate, writeJson, norm, runLog } from './lib.ts';
import { briefSchema } from './schemas.ts';

const instructions = [
  'Turn this page into a content brief for a new article and a short slide deck based on it.',
  "key_points.supporting_quote must be ONE sentence copied word for word from the page's main text, with no changes. If no sentence supports a point, drop the point.",
  'outline is the section plan for the article; slide_plan is a 5-8 slide deck covering the same material.',
  'faq holds questions a reader of this page would still have, answered only from the page.',
  'Audience: content marketers and developers who will read the new piece.',
].join('\n');

export async function flowB(url: string) {
  const slug = new URL(url).hostname.replace(/^www\./, '').split('.')[0] + '-' + new URL(url).pathname.split('/').filter(Boolean).pop();
  console.log(`[B] brief: ${url}`);
  const brief = await generateJson(`B:brief:${slug}`, { url, json_schema: briefSchema, instructions });
  const t0 = performance.now();
  const { data: md, response } = await client.extract.markdown({ url, content: 'full' } as any).withResponse();
  runLog.push({ label: `B:verify:${slug}`, endpoint: '/extract/markdown', ms: Math.round(performance.now() - t0), ok: true, status: response.status, traceId: response.headers.get('x-trace-id'), cache: response.headers.get('x-tabstack-cache') });
  const page = norm(md.content ?? '');
  const quotes = (brief.key_points ?? []).map((k: any) => ({ quote: k.supporting_quote, verbatim: page.includes(norm(k.supporting_quote ?? '')) }));
  const verbatimRate = quotes.length ? quotes.filter((q: any) => q.verbatim).length / quotes.length : 0;
  const out = { url, generated_at: new Date().toISOString(), brief, checks: { schema_errors: validate(briefSchema, brief), quotes, verbatim_rate: Number(verbatimRate.toFixed(2)), page_markdown_chars: (md.content ?? '').length } };
  writeJson(`out/brief-${slug}.json`, out);
  console.log(`[B] ${slug}: schema errors ${out.checks.schema_errors.length}, verbatim quotes ${quotes.filter((q: any) => q.verbatim).length}/${quotes.length}`);
  return out;
}
