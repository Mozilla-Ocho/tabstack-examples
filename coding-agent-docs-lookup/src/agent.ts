// A small coding-agent loop on a local model (Ollama) that is given the two
// Tabstack tools. Shows the JSON Schema tool definitions work in a real
// tool-calling loop and times each tool call inside the agent's turn.
import { writeFileSync, mkdirSync } from 'node:fs';
import { toolDefinitions, callTool } from './tools.ts';
import { s, stamp, isMain } from './stats.ts';

const OLLAMA = process.env.OLLAMA_URL ?? 'http://localhost:11434';
const MODEL = process.env.AGENT_MODEL ?? 'qwen3:8b';
const MAX_STEPS = 5;

type Msg = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> } }>;
  tool_name?: string;
};

const SYSTEM =
  'You are a coding agent. Your training data may be out of date. Before you write code that depends on a ' +
  'library API you are not sure is current, call docs_lookup. If you have an official docs URL and need an ' +
  'exact signature, call fetch_docs_page. Base your answer on the tool results and cite the source URLs.';

const TASKS = [
  'Write a Python 3.12 function that returns the current UTC time as a timezone-aware datetime. Make sure you do not use anything deprecated.',
  'A teammate left this review comment on my Node.js PR: "fs.existsSync is deprecated, replace it with fs.promises.access". Should I change my code? Answer yes or no and why.',
  'Show me how to read cookies in a Next.js App Router server component with the current API.',
];

async function chat(messages: Msg[]) {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages, tools: toolDefinitions, stream: false, options: { temperature: 0 } }),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  return (await res.json()) as { message: Msg };
}

export async function runAgent() {
  try {
    const tags = await fetch(`${OLLAMA}/api/tags`).then((r) => r.json() as Promise<{ models: { name: string }[] }>);
    if (!tags.models.some((m) => m.name === MODEL)) {
      console.log(`Ollama is up but ${MODEL} is not pulled; skipping the agent loop (ollama pull ${MODEL}).`);
      return;
    }
  } catch {
    console.log(`Ollama is not reachable at ${OLLAMA}; skipping the agent loop.`);
    return;
  }

  const transcript: unknown[] = [];
  for (const task of TASKS) {
    const t0 = performance.now();
    const messages: Msg[] = [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: task },
    ];
    const toolLog: Array<{ name: string; args: unknown; ms: number; resultChars: number }> = [];
    let final = '';
    let modelMs = 0;
    let textCallsRecovered = 0;
    for (let step = 0; step < MAX_STEPS; step++) {
      const m0 = performance.now();
      const { message } = await chat(messages);
      modelMs += performance.now() - m0;
      // qwen2.5-coder on Ollama often writes the tool call as JSON text in content
      // instead of tool_calls (Ollama / model template issue, not Tabstack). Recover it.
      if (!message.tool_calls?.length) {
        const textCall = parseTextToolCall(message.content);
        if (textCall) {
          message.tool_calls = [{ function: textCall }];
          textCallsRecovered++;
        }
      }
      messages.push(message);
      if (!message.tool_calls?.length) {
        final = message.content;
        break;
      }
      for (const call of message.tool_calls) {
        const c0 = performance.now();
        const out = await callTool(call.function.name, call.function.arguments ?? {});
        const ms = Math.round(performance.now() - c0);
        toolLog.push({ name: call.function.name, args: call.function.arguments, ms, resultChars: out.length });
        console.log(`  tool ${call.function.name}(${JSON.stringify(call.function.arguments)}) ${s(ms)}`);
        messages.push({ role: 'tool', content: out, tool_name: call.function.name });
      }
    }
    const totalMs = Math.round(performance.now() - t0);
    console.log(`\nTASK: ${task}\nModel: ${MODEL}. Tools: ${toolLog.length} (recovered from text: ${textCallsRecovered}), tool time ${s(toolLog.reduce((a, t) => a + t.ms, 0))}, model time ${s(modelMs)}, total ${s(totalMs)}\n${final}\n`);
    transcript.push({ task, model: MODEL, textCallsRecovered, toolLog, modelMs: Math.round(modelMs), totalMs, final, messages });
  }
  mkdirSync('runs', { recursive: true });
  const file = `runs/agent-${stamp()}.json`;
  writeFileSync(file, JSON.stringify(transcript, null, 2));
  console.log(`wrote ${file}`);
}


const TOOL_NAMES = new Set(toolDefinitions.map((t) => t.function.name as string));

function parseTextToolCall(content: string): { name: string; arguments: Record<string, unknown> } | null {
  const m = content.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const obj = JSON.parse(m[0]) as { name?: string; arguments?: Record<string, unknown> };
    if (obj.name && TOOL_NAMES.has(obj.name)) return { name: obj.name, arguments: obj.arguments ?? {} };
  } catch {
    // not JSON
  }
  return null;
}

if (isMain(import.meta.url)) await runAgent();
