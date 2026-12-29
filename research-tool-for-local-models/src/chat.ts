// Interactive chat: npm run chat
import * as readline from "node:readline/promises";
import { ask, newHistory, render, MODEL } from "./agent.ts";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const history = newHistory();
console.log(`Local model: ${MODEL}. Tools: web_research, read_url. Empty line to quit.`);

while (true) {
  const line = (await rl.question("\nyou> ")).trim();
  if (!line) break;
  try {
    const turn = await ask(history, line);
    for (const t of turn.tools) {
      console.log(`  [${t.tool} ${t.ok ? "ok" : "failed"} ${Math.round(t.ms)} ms] ${t.detail}`);
    }
    console.log(`\nassistant> ${render(turn)}`);
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  }
}
rl.close();
