// Flow A: topic -> /research -> /generate/json -> cited outline JSON.
// /generate/json needs a URL and has no text input, so the research report and source list ride in `instructions`
// (20,000-char cap) and the URL is the top cited page.
import { research, generateJson, validate, writeJson, client, runLog, norm } from './lib.ts';
import { outlineSchema } from './schemas.ts';

const MAX_INSTR = 20000;

export async function flowA(topic: string, mode: 'fast' | 'balanced' = 'fast') {
  console.log(`[A] research (${mode}): ${topic}`);
  const r = await research(`A:research:${mode}`, topic, mode);
  if (r.errorEvt || !r.complete) throw new Error(`research failed: ${JSON.stringify(r.errorEvt ?? r.counts)}`);
  const report: string = r.complete.report;
  const cited: any[] = r.complete.metadata?.citedPages ?? [];
  console.log(`[A] research done in ${r.ms} ms, ${cited.length} cited pages, actions=${r.complete.usage?.actions ?? 'n/a'}`);
  if (cited.length === 0) throw new Error('research returned no cited pages');

  // Source list numbered to match the report's [n] markers ([n] -> citedPages[n-1]).
  const sources = cited.map((p, i) => `[${i + 1}] ${p.title ?? '(untitled)'} | ${p.url}`).join('\n');
  const rules = [
    'You are drafting a content outline for a blog article.',
    'Use ONLY the RESEARCH NOTES and SOURCES below as your facts; the page at the URL is source [1].',
    'Every key_points.claim must be supported by the notes, and source_ids must list the SOURCES numbers that support it (the [n] markers in the notes).',
    'Do not invent statistics, names, or sources. Do not use a source number that is not in SOURCES.',
    'Write for content marketers deciding how to work on the topic.',
  ].join('\n');
  let notes = report;
  const fixed = `${rules}\n\nSOURCES:\n${sources}\n\nRESEARCH NOTES:\n`;
  let truncated = false;
  if (fixed.length + notes.length > MAX_INSTR) { notes = notes.slice(0, MAX_INSTR - fixed.length - 20) + '\n[notes truncated]'; truncated = true; }
  const instructions = fixed + notes;

  const outline = await generateJson('A:outline', { url: cited[0].url, json_schema: outlineSchema, instructions });

  // Checks: schema, and every source id maps to a cited page.
  const schemaErrors = validate(outlineSchema, outline);
  const badIds: number[] = [];
  const pointsTotal = (outline.sections ?? []).reduce((n: number, s: any) => n + (s.key_points?.length ?? 0), 0);
  for (const s of outline.sections ?? []) for (const kp of s.key_points ?? []) for (const id of kp.source_ids ?? []) if (!(id >= 1 && id <= cited.length)) badIds.push(id);
  // Resolve ids to URLs for the output file.
  const resolved = {
    ...outline,
    sections: (outline.sections ?? []).map((s: any) => ({ ...s, key_points: (s.key_points ?? []).map((kp: any) => ({ ...kp, sources: (kp.source_ids ?? []).map((id: number) => cited[id - 1]?.url ?? `INVALID:${id}`) })) })),
  };
  // Fact-check: every number in a claim must appear in the research notes or in one of the claim's cited pages.
  const pageCache = new Map<string, string | null>();
  async function pageText(url: string) {
    if (!pageCache.has(url)) {
      const t0 = performance.now();
      try {
        const { data, response } = await client.extract.markdown({ url }).withResponse();
        runLog.push({ label: 'A:factcheck', endpoint: '/extract/markdown', ms: Math.round(performance.now() - t0), ok: true, status: response.status, traceId: response.headers.get('x-trace-id'), cache: response.headers.get('x-tabstack-cache'), finalUrl: url });
        pageCache.set(url, norm(data.content ?? ''));
      } catch (e: any) {
        runLog.push({ label: 'A:factcheck', endpoint: '/extract/markdown', ms: Math.round(performance.now() - t0), ok: false, status: e?.status, finalUrl: url, error: String(e?.message ?? e).slice(0, 200) });
        pageCache.set(url, null);
      }
    }
    return pageCache.get(url);
  }
  const notesN = norm(report);
  const numericClaims: any[] = [];
  for (const s of resolved.sections) for (const kp of s.key_points) {
    // Numbers in the claim, without thousands separators or a trailing %. Single digits and years are skipped:
    // they appear on almost any page, so finding them proves nothing.
    const nums: string[] = [...new Set((kp.claim.match(/\d[\d,.]*/g) ?? [])
      .map((n: string) => n.replace(/[.,]$/, '').replace(/,(?=\d{3}\b)/g, ''))
      .filter((n: string) => !/^\d$/.test(n) && !/^(19|20)\d\d$/.test(n)))] as string[];
    if (!nums.length) continue;
    const texts = await Promise.all(kp.sources.map((u: string) => (u.startsWith('INVALID') ? null : pageText(u))));
    const has = (text: string | null | undefined, n: string) =>
      !!text && new RegExp(`(?<![\\d.])${n.replace(/\./g, '\\.')}(?![\\d]|\\.\\d)`).test(text.replace(/(\d),(?=\d{3}\b)/g, '$1'));
    const found = nums.map(n => ({ n, in_notes: has(notesN, n), in_cited_page: texts.some(t => has(t, n)) }));
    numericClaims.push({ claim: kp.claim, sources: kp.sources, numbers: found, unreadable_sources: kp.sources.filter((_: string, i: number) => texts[i] == null) });
  }
  const nNums = numericClaims.flatMap(c => c.numbers);
  const supported = nNums.filter(x => x.in_cited_page).length;
  const out = {
    topic, mode, generated_at: new Date().toISOString(),
    research: { ms: r.ms, trace_id: r.traceId, usage_actions: r.complete.usage?.actions ?? null, cited_pages: cited.map((p, i) => ({ n: i + 1, url: p.url, title: p.title ?? null })), report_chars: report.length, instructions_chars: instructions.length, notes_truncated: truncated, event_counts: r.counts },
    outline: resolved,
    checks: { schema_errors: schemaErrors, sections: outline.sections?.length ?? 0, key_points: pointsTotal, invalid_source_ids: badIds, all_sources_cited: badIds.length === 0, numeric_claims: numericClaims.length, numbers_checked: nNums.length, numbers_in_cited_page: supported, numbers_only_in_notes: nNums.filter(x => !x.in_cited_page && x.in_notes).length, numbers_unsupported: nNums.filter(x => !x.in_cited_page && !x.in_notes).length },
    factcheck: numericClaims,
  };
  writeJson(`out/outline${mode === 'balanced' ? '-balanced' : ''}.json`, out);
  writeJson(`out/research-report${mode === 'balanced' ? '-balanced' : ''}.json`, { report, citedPages: cited, metadata_keys: Object.keys(r.complete.metadata ?? {}) });
  console.log(`[A] outline: ${out.checks.sections} sections, ${pointsTotal} points, schema errors ${schemaErrors.length}, invalid source ids ${badIds.length}`);
  return out;
}
