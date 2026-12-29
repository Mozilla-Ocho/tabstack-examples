// Scripted turns that check the Working means, written to results/demo.json.
import { writeFileSync, mkdirSync } from "node:fs";
import { ask, newHistory, render, MODEL } from "../src/agent.ts";

type Case = {
  id: string;
  prompt: string;
  expectTool: "web_research" | "read_url" | null;
  expectUrl?: string;
};

const CASES: Case[] = [
  { id: "full-moon", prompt: "When is the next full moon?", expectTool: "web_research" },
  {
    id: "ollama-release",
    prompt: "What is the latest Ollama release version, and what changed in it?",
    expectTool: "web_research",
  },
  {
    id: "pasted-link",
    prompt:
      "What does this page say the default request timeout is? https://docs.searxng.org/admin/settings/settings_outgoing.html",
    expectTool: "read_url",
    expectUrl: "https://docs.searxng.org/admin/settings/settings_outgoing.html",
  },
  { id: "no-web-needed", prompt: "What is 17 times 23?", expectTool: null },
];

const URL_RE = /https?:\/\/\S+|\[\d+\]/;
const out: unknown[] = [];
let pass = 0;

for (const c of CASES) {
  const history = newHistory();
  const turn = await ask(history, c.prompt);
  const used = turn.tools.map((t) => t.tool);
  const checks: Record<string, boolean> = {};
  if (c.expectTool === null) {
    checks.noToolCalled = used.length === 0;
  } else {
    checks.calledExpectedTool = used.includes(c.expectTool);
    checks.toolSucceeded = turn.tools.every((t) => t.ok);
    checks.answerCitesSource = URL_RE.test(turn.answer);
  }
  if (c.expectUrl) {
    checks.readExactUrl = turn.tools.some((t) => t.tool === "read_url" && t.args.url === c.expectUrl);
  }
  const ok = Object.values(checks).every(Boolean);
  if (ok) pass++;

  console.log(`\n=== ${c.id} ${ok ? "PASS" : "FAIL"} ===`);
  console.log(`you> ${c.prompt}`);
  for (const t of turn.tools) {
    console.log(`  [${t.tool} ${t.ok ? "ok" : "failed"} ${Math.round(t.ms)} ms] ${JSON.stringify(t.args)} ${t.detail}`);
  }
  console.log(`assistant> ${render(turn)}`);
  console.log(
    `  timing: total ${Math.round(turn.totalMs)} ms = model ${Math.round(turn.modelMs)} ms + tools ${Math.round(turn.toolMs)} ms`,
  );
  console.log(`  checks: ${JSON.stringify(checks)}`);

  out.push({ ...c, model: MODEL, ok, checks, tools: turn.tools, answer: turn.answer, sources: turn.sources, pages: turn.pages, modelMs: turn.modelMs, toolMs: turn.toolMs, totalMs: turn.totalMs });
}

mkdirSync("results", { recursive: true });
writeFileSync("results/demo.json", JSON.stringify({ at: new Date().toISOString(), model: MODEL, pass, total: CASES.length, cases: out }, null, 2));
console.log(`\ndemo: ${pass}/${CASES.length} cases pass. Written to results/demo.json`);
if (pass !== CASES.length) process.exitCode = 1;
