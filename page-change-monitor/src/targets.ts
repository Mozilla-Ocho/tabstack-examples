import type { Kind, KindSpec } from './schemas.js';

export interface Target {
  id: string;
  kind: Kind;
  url: string;
  effort: 'min' | 'standard' | 'max';
  keyFields?: string[]; // overrides the kind's key
  ignoreFields?: string[]; // fields that change on every load by design (relative times)
  spec?: KindSpec; // a page-specific schema in place of the kind's generic one
  noGate?: boolean; // markdown cannot see this page's data (script-filled), so never skip extract.json
}

export const TARGETS: Target[] = [
  // A menu: items and prices kept current
  { id: 'sweetgreen-menu', kind: 'menu', url: 'https://www.sweetgreen.com/menu', effort: 'standard' },
  // Pricing pages: keep a model's knowledge of plans and prices current
  { id: 'github-pricing', kind: 'pricing', url: 'https://github.com/pricing', effort: 'standard' },
  { id: 'vercel-pricing', kind: 'pricing', url: 'https://vercel.com/pricing', effort: 'standard' },
  // A council agenda index, with a schema that names exactly one list. A generic listing schema on this
  // page returned a different number of items on reads of identical bytes; this one stays stable.
  {
    id: 'portland-council-meetings', kind: 'listing', url: 'https://www.portland.gov/council/agenda', effort: 'standard',
    spec: {
      arrayField: 'meetings',
      keyFields: ['url', 'title'],
      schema: {
        type: 'object',
        description: 'Portland City Council agenda index page.',
        properties: {
          meetings: {
            type: 'array',
            description: 'One entry per council meeting agenda link (for example "December 16-17, 2026 Council agenda"). Do not include individual agenda items, votes or reports.',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Agenda link text.' },
                url: { type: ['string', 'null'], description: 'Absolute URL of the agenda.' },
              },
              required: ['title'],
            },
          },
        },
        required: ['meetings'],
      },
    },
  },
  // A government news list
  { id: 'nist-csrc-news', kind: 'listing', url: 'https://csrc.nist.gov/news', effort: 'standard' },
  // A fast-moving list. "3 hours ago" changes on every load, so the date field is ignored.
  { id: 'hn-front', kind: 'listing', url: 'https://news.ycombinator.com/', effort: 'standard', ignoreFields: ['date'] },
  // A guarded case: this site answers the fetch with a 200 from a different host (a bot-check page).
  // Only X-Tabstack-Final-Url shows it, and the run keeps the last good snapshot.
  { id: 'federalregister-epa', kind: 'listing', url: 'https://www.federalregister.gov/agencies/environmental-protection-agency', effort: 'standard' },
  // Control: a static demo store that does not change. Any diff here is extraction drift.
  { id: 'books-control', kind: 'listing', url: 'https://books.toscrape.com/', effort: 'standard' },
];
