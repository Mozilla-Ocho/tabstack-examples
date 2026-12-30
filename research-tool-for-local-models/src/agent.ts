// A local model on Ollama with two web tools it calls on its own:
// web_research (Tabstack /research) and read_url (Tabstack /extract/markdown).
import { webResearch, readUrl, formatSources, type Source } from "./tabstack.ts";

export const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
export const MODEL = process.env.OLLAMA_MODEL ?? "qwen3:8b";

const MAX_PAGE_CHARS = 8000; // keep a page inside an 8B model's context

export const SYSTEM = [
  "You are a helpful assistant running on the user's own machine.",
  "You have two tools.",
  "Call web_research for any question about current events, today's date, upcoming dates,",
  "versions, releases, prices, or anything that may have changed after your training.",
  "Call read_url when the user gives you a URL, with that exact URL.",
  "Answer only from tool results when you used a tool, and cite the source URL for each fact.",
  "If the tool result does not answer the question, say so.",
  "Do not call a tool for arithmetic or general knowledge that does not change.",
].join(" ");

const TOOLS = [
  {
    type: "function",
    function: {
      name: "web_research",
      description:
        "Research a question on the live web. Returns a short report with numbered, cited sources.",
      parameters: {
        type: "object",
        properties: { question: { type: "string", description: "The question to research" } },
        required: ["question"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_url",
      description: "Read one web page the user gave you and return its main content as markdown.",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "The full URL, starting with http" } },
        required: ["url"],
      },
    },
  },
];

type ToolCall = { function: { name: string; arguments: Record<string, unknown> } };
export type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[];
  tool_name?: string;
};

export type ToolTrace = {
  tool: string;
  args: Record<string, unknown>;
  ms: number;
  ok: boolean;
  detail: string; // trace id, cache state, actions, or the error
};

export type Turn = {
  answer: string;
  sources: Source[];
  pages: { url: string; title: string | null }[];
  tools: ToolTrace[];
  modelMs: number;
  toolMs: number;
  totalMs: number;
};

async function ollamaChat(messages: Message[], withTools = true): Promise<{ message: Message; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages,
      ...(withTools ? { tools: TOOLS } : {}),
      stream: false,
      think: false, // qwen3 thinks by default; off keeps a turn short
      options: { temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama returned ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { message: Message };
  return { message: data.message, ms: performance.now() - t0 };
}

async function runTool(call: ToolCall, turn: Turn): Promise<string> {
  const { name, arguments: args } = call.function;
  const t0 = performance.now();
  try {
    if (name === "web_research") {
      const r = await webResearch(String(args.question ?? ""));
      turn.tools.push({
        tool: name,
        args,
        ms: performance.now() - t0,
        ok: true,
        detail: `actions=${r.actions} sources=${r.sources.length} trace=${r.traceId}`,
      });
      const offset = turn.sources.length;
      turn.sources.push(...r.sources);
      if (r.sources.length === 0) {
        return `Report (no cited sources; tell the user it is unverified):\n${r.report}`;
      }
      // Renumber so citations stay unique across several research calls in one turn.
      const report = r.report.replace(/\[(\d+)\]/g, (_, n) => `[${Number(n) + offset}]`);
      const list = r.sources
        .map((s, i) => `[${i + 1 + offset}] ${s.title ?? "(untitled)"} - ${s.url}`)
        .join("\n");
      return `Report:\n${report}\n\nSources:\n${list}`;
    }
    if (name === "read_url") {
      const p = await readUrl(String(args.url ?? ""));
      turn.tools.push({
        tool: name,
        args,
        ms: performance.now() - t0,
        ok: p.content.trim() !== "", // a 200 with no text is not a read
        detail: `cache=${p.cache} chars=${p.content.length} trace=${p.traceId}`,
      });
      if (!p.content.trim()) {
        return `The page was not read: ${p.finalUrl ?? p.url} came back with no text. Tell the user.`;
      }
      const cut = p.content.length > MAX_PAGE_CHARS;
      const title = p.title ?? "(untitled)";
      turn.pages.push({
        url: p.finalUrl ?? p.url,
        title: cut ? `${title} (only the first ${MAX_PAGE_CHARS} characters were read)` : title,
      });
      const note = cut
        ? "The rest of this page was cut. If the answer is not below, say so; do not answer from memory.\n"
        : "";
      return `URL: ${p.finalUrl ?? p.url}\nTitle: ${title}\n${note}\n${p.content.slice(0, MAX_PAGE_CHARS)}`;
    }
    return `Unknown tool ${name}`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    turn.tools.push({ tool: name, args, ms: performance.now() - t0, ok: false, detail: msg });
    return `The ${name} tool failed: ${msg}. Tell the user you could not reach the web for this.`;
  }
}

/** Run one user turn: the model may call tools up to `maxRounds` times. */
export async function ask(history: Message[], userText: string, maxRounds = 3): Promise<Turn> {
  const t0 = performance.now();
  const turn: Turn = { answer: "", sources: [], pages: [], tools: [], modelMs: 0, toolMs: 0, totalMs: 0 };
  history.push({ role: "user", content: userText });

  for (let round = 0; round <= maxRounds; round++) {
    // The last round sends no tools, so the model has to answer with what it has.
    const { message, ms } = await ollamaChat(history, round < maxRounds);
    turn.modelMs += ms;
    history.push(message);
    const calls = message.tool_calls ?? [];
    if (calls.length === 0 || round === maxRounds) {
      turn.answer = message.content.trim();
      break;
    }
    for (const call of calls) {
      const before = performance.now();
      const result = await runTool(call, turn);
      turn.toolMs += performance.now() - before;
      history.push({ role: "tool", tool_name: call.function.name, content: result });
    }
  }
  turn.totalMs = performance.now() - t0;
  return turn;
}

export function newHistory(): Message[] {
  return [{ role: "system", content: SYSTEM }];
}

/** The answer plus the sources the tools returned, so citations survive the model. */
export function render(turn: Turn): string {
  const parts = [turn.answer];
  if (turn.sources.length) parts.push(`\nSources:\n${formatSources(turn.sources)}`);
  if (turn.pages.length)
    parts.push(`\nRead:\n${turn.pages.map((p) => `- ${p.title ?? "(untitled)"} - ${p.url}`).join("\n")}`);
  return parts.join("\n");
}
