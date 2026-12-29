// One docs_lookup call from the command line, no local model needed:
//   npm run lookup -- "Is datetime.datetime.utcnow() deprecated?"
import { docsLookup } from './tools.ts';
import { s } from './stats.ts';

const question = process.argv.slice(2).join(' ').trim();
if (!question) {
  console.error('usage: npm run lookup -- "your question"');
  process.exit(64);
}

const r = await docsLookup({ question });
if (!r.ok) {
  console.error(`docs_lookup failed: ${r.error}`);
  process.exit(1);
}
console.log(r.answer);
console.log('\nSources:');
for (const src of r.sources) console.log(`[${src.n}] ${src.title} - ${src.url}`);
console.log(`\nverdict: ${r.verdict ?? 'none'}  first event ${s(r.timing.firstEventMs)}  complete ${s(r.timing.completeMs)}  actions ${r.actions ?? 'n/a'}`);
