// npm run all: both benchmarks, then the agent loop.
import { runResearchBench } from './bench-research.ts';
import { runExtractBench } from './bench-extract.ts';
import { runAgent } from './agent.ts';

if (!process.env.TABSTACK_API_KEY) {
  console.error('Set TABSTACK_API_KEY in the environment first.');
  process.exit(1);
}

console.log('== 1/3 docs_lookup: 20 coding-agent questions on /research (fast)\n');
await runResearchBench();
console.log('\n== 2/3 fetch_docs_page: official docs pages on /extract/markdown, cold and warm\n');
await runExtractBench();
console.log('\n== 3/3 agent loop: local coding model with both tools\n');
await runAgent();
