// Delete the chunks of articles the site removed. Usage: npm run prune-removed [-- url ...]
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import Tabstack, { APIError } from "@tabstack/sdk";

if (!process.env.TABSTACK_API_KEY) {
  console.error("Set TABSTACK_API_KEY first.");
  process.exit(1);
}

const client = new Tabstack();
const CHUNKS = fileURLToPath(new URL("../out/chunks.jsonl", import.meta.url));

/** True only when the site itself says the page is gone. Anything else keeps the chunks. */
async function isGone(url: string): Promise<boolean> {
  try {
    // effort "max" loads the page in a browser, and its origin status is the site's own answer.
    const { response } = await client.extract
      .markdown({ url, effort: "max", nocache: true })
      .withResponse();
    return ["404", "410"].includes(response.headers.get("x-tabstack-origin-status") ?? "");
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    if (error.status === 401 || error.status === 402) throw error; // a key or credit problem, not the page
    if (error.message.includes("url not found")) return true;
    console.error(`kept ${url}: ${error.message}`);
    return false;
  }
}

async function main() {
  if (!existsSync(CHUNKS)) {
    console.error("No out/chunks.jsonl yet. Run npm start first.");
    process.exit(1);
  }
  const lines = (await readFile(CHUNKS, "utf8")).split("\n").filter(Boolean);
  const stored = lines.map((line) => JSON.parse(line) as { source_url: string });
  // Pass the URLs discovery no longer finds, or nothing to check every stored page.
  const storedUrls = new Set(stored.map((chunk) => chunk.source_url));
  const args = [...new Set(process.argv.slice(2))];
  for (const url of args) if (!storedUrls.has(url)) console.error(`not in out/chunks.jsonl, skipped: ${url}`);
  const urls = args.length ? args.filter((url) => storedUrls.has(url)) : [...storedUrls];

  const gone = new Set<string>();
  for (const url of urls) {
    if (await isGone(url)) gone.add(url);
  }

  const kept = stored.filter((chunk) => !gone.has(chunk.source_url));
  await writeFile(CHUNKS, kept.map((chunk) => JSON.stringify(chunk) + "\n").join(""));
  for (const url of gone) console.log(`gone ${url}`);
  console.log(`checked ${urls.length} pages, deleted ${stored.length - kept.length} chunks, kept ${kept.length}`);
}

main().catch((error) => {
  console.error(error instanceof APIError ? `Tabstack error: ${error.message}` : error);
  process.exit(1);
});
