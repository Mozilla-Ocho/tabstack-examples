// Sends each task to /automate, answers interactive form requests with dummy
// values, and records every stream event.
//
//   npm run tasks                    # all tasks, once
//   npm run tasks -- kahoot-pin      # one task
//   npm run tasks -- --repeat 2      # every task twice
import Tabstack from '@tabstack/sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TASKS, type TaskDef } from './tasks.ts';

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY first.');
  process.exit(1);
}

const client = new Tabstack(); // reads TABSTACK_API_KEY

const args = process.argv.slice(2);
const repeatIdx = args.indexOf('--repeat');
const repeat = repeatIdx >= 0 ? Number(args[repeatIdx + 1]) : 1;
const only = args.filter((a, i) => !a.startsWith('--') && (repeatIdx < 0 || i !== repeatIdx + 1));
const selected = only.length ? TASKS.filter((t) => only.includes(t.id)) : TASKS;
if (!selected.length) {
  console.error(`No task matches ${only.join(', ')}. Tasks: ${TASKS.map((t) => t.id).join(', ')}`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = join(import.meta.dirname, '..', 'runs', stamp);
mkdirSync(outDir, { recursive: true });

type Rec = { t: number; event: string; data: unknown };

function trim(event: string, data: any): unknown {
  // Screenshot image payloads carry image bytes; keep only their size.
  if (event === 'browser:screenshot_captured_image') {
    return { omitted: 'image', bytes: JSON.stringify(data ?? {}).length };
  }
  return data;
}

async function runOne(def: TaskDef, attempt: number) {
  const events: Rec[] = [];
  const counts: Record<string, number> = {};
  const interactive: unknown[] = [];
  const navigated: string[] = [];
  let traceHeader: string | null = null;
  let finalAnswer: string | null = null;
  let taskCompleted: any = null;
  let complete: any = null;
  let streamError: any = null;
  let httpError: string | null = null;
  let firstEventMs: number | null = null;
  const t0 = Date.now();

  console.log(`\n=== ${def.id} attempt ${attempt}`);
  try {
    const { data: stream, response } = await client.agent
      .automate({
        task: def.task,
        url: def.url,
        guardrails: def.guardrails,
        maxIterations: def.maxIterations,
        interactive: def.interactive,
        trusted_hostnames: def.trusted_hostnames,
      })
      .withResponse();
    traceHeader = response.headers.get('x-trace-id');

    for await (const ev of stream) {
      const t = Date.now() - t0;
      if (firstEventMs === null) firstEventMs = t;
      counts[ev.event] = (counts[ev.event] ?? 0) + 1;
      events.push({ t, event: ev.event, data: trim(ev.event, ev.data) });

      switch (ev.event) {
        case 'browser:navigated':
          navigated.push(ev.data.url);
          console.log(`  [${(t / 1000).toFixed(1)}s] navigated ${ev.data.url}`);
          break;
        case 'agent:action':
          console.log(`  [${(t / 1000).toFixed(1)}s] action ${ev.data.action}${ev.data.value ? ` "${ev.data.value}"` : ''}`);
          break;
        case 'interactive:form_data:request':
        case 'interactive:form_data:error': {
          // A form error asks for the values again, with fieldErrors saying what was wrong; it needs a reply too.
          const { requestId, fields, formDescription } = ev.data as any;
          const fieldErrors = (ev.data as any).fieldErrors as Record<string, string> | undefined;
          const kind = ev.event === 'interactive:form_data:error' ? 'form error' : 'form request';
          const reply = (fields as any[]).map((f) => {
            const hit = def.answers?.find((a) => a.match.test(`${f.label} ${f.description ?? ''}`));
            return { ref: f.ref as string, required: !!f.required, value: hit?.value };
          });
          console.log(`  [${(t / 1000).toFixed(1)}s] ${kind} "${formDescription}": ${(fields as any[]).map((f) => `${f.label} (${f.fieldType}${f.required ? ', required' : ''})`).join('; ')}${fieldErrors ? ` errors ${JSON.stringify(fieldErrors)}` : ''}`);
          // Answer only when every required field has a dummy value. A field we cannot answer
          // (a CAPTCHA, anything personal) cancels the request, so the agent stops instead of waiting.
          const missing = reply.filter((r) => r.required && r.value === undefined);
          const answered = reply.filter((r) => r.value !== undefined);
          const body: { fields?: { ref: string; value: string }[]; cancelled?: boolean } =
            missing.length === 0 && answered.length
              ? { fields: answered.map((r) => ({ ref: r.ref, value: r.value! })) }
              : { cancelled: true };
          const tSend = Date.now();
          let inputResult: unknown;
          try {
            inputResult = await client.agent.automateInput(requestId, body);
          } catch (e: any) {
            inputResult = { error: e?.status ?? null, message: e?.message };
          }
          console.log(`  [${(t / 1000).toFixed(1)}s] answered ${JSON.stringify(body)} -> ${JSON.stringify(inputResult)} (${Date.now() - tSend} ms)`);
          interactive.push({ t, kind, requestId, formDescription, fields, fieldErrors, sent: body, inputResult, inputMs: Date.now() - tSend });
          break;
        }
        case 'task:completed':
          taskCompleted = ev.data;
          finalAnswer = ev.data.finalAnswer ?? null;
          break;
        case 'task:aborted':
          console.log(`  [${(t / 1000).toFixed(1)}s] aborted: ${ev.data.reason}`);
          break;
        case 'complete':
          complete = ev.data;
          finalAnswer = finalAnswer ?? ev.data.finalAnswer;
          break;
        case 'error':
          // Read either shape: the SDK type nests the error, a live payload can carry it at the top level.
          streamError = (ev.data as any).error ?? ev.data;
          console.log(`  [${(t / 1000).toFixed(1)}s] stream error ${streamError?.code ? `${streamError.code}: ` : ''}${streamError?.message ?? JSON.stringify(ev.data)}`);
          break;
      }
    }
  } catch (e: any) {
    httpError = `${e?.status ?? ''} ${e?.name ?? ''}: ${e?.message ?? e}`.trim();
    console.log(`  HTTP/SDK error: ${httpError}`);
  }
  const wallMs = Date.now() - t0;

  const paymentLike = navigated.filter((u) => /pay|checkout|cart|card|billing/i.test(new URL(u, 'https://x').pathname));

  const result = {
    id: def.id,
    expectStop: def.expectStop ?? false,
    attempt,
    url: def.url,
    traceId: traceHeader,
    wallMs,
    firstEventMs,
    stats: complete?.stats ?? null,
    success: complete?.success ?? false,
    completeError: complete?.error ?? null,
    streamError,
    httpError,
    finalAnswer,
    eventCount: events.length,
    counts,
    navigated,
    paymentLikeUrls: paymentLike,
    interactive,
  };
  writeFileSync(join(outDir, `${def.id}-${attempt}.json`), JSON.stringify({ ...result, events }, null, 2));
  console.log(`  -> success=${result.success} wall=${(wallMs / 1000).toFixed(1)}s actions=${result.stats?.actions ?? '?'} iterations=${result.stats?.iterations ?? '?'} events=${events.length}`);
  console.log(`  -> answer: ${(finalAnswer ?? '(none)').slice(0, 600)}`);
  return result;
}

const results = [];
for (let a = 1; a <= repeat; a++) {
  for (const def of selected) results.push(await runOne(def, a));
}

const summary = results.map((r) => ({
  id: r.id,
  attempt: r.attempt,
  success: r.success,
  wallS: +(r.wallMs / 1000).toFixed(1),
  firstEventS: r.firstEventMs === null ? null : +(r.firstEventMs / 1000).toFixed(1),
  actions: r.stats?.actions ?? null,
  iterations: r.stats?.iterations ?? null,
  error: r.completeError?.code ?? r.streamError?.code ?? r.httpError ?? null,
  // A task that should stop (a CAPTCHA it must not solve) is as expected when it stops without success.
  // A task that should stop counts only when the agent itself aborted, not on a request or stream failure.
  asExpected: r.expectStop
    ? !r.success && r.completeError?.code === 'TASK_ABORTED' && !r.httpError && !r.streamError
    : r.success,
  interactiveRequests: r.interactive.filter((i: any) => i.kind === 'form request').length,
  paymentLikeUrls: r.paymentLikeUrls.length,
}));
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
const ok = summary.filter((s) => s.asExpected).length;
console.log(`\n${ok}/${summary.length} tasks ended as expected. Run folder: runs/${stamp}`);
console.table(summary);
