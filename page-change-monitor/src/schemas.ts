// One JSON schema per page kind. `arrayField` is the list the diff walks;
// `keyFields` build a stable per-item key so the diff can tell
// "added / removed" from "changed".

export type Kind = 'menu' | 'pricing' | 'listing';

export interface KindSpec {
  arrayField: string;
  keyFields: string[];
  schema: Record<string, unknown>;
}

const nullableString = (description: string) => ({ type: ['string', 'null'], description });
const nullableNumber = (description: string) => ({ type: ['number', 'null'], description });

export const KINDS: Record<Kind, KindSpec> = {
  menu: {
    arrayField: 'items',
    keyFields: ['section', 'name'],
    schema: {
      type: 'object',
      description: 'A restaurant or food brand menu page.',
      properties: {
        items: {
          type: 'array',
          description: 'Every food or drink item listed on the menu. Skip navigation, promos and footer links.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Item name exactly as shown.' },
              section: nullableString('Menu section heading the item sits under, for example "Burgers". Null if the page has no sections.'),
              price_usd: nullableNumber('Listed price in USD. Null when the page shows no price for the item.'),
              calories: nullableNumber('Calories if shown next to the item, else null.'),
            },
            required: ['name'],
          },
        },
      },
      required: ['items'],
    },
  },
  pricing: {
    arrayField: 'plans',
    keyFields: ['name'],
    schema: {
      type: 'object',
      description: 'A software product pricing page.',
      properties: {
        plans: {
          type: 'array',
          description: 'Each pricing plan or tier on the page.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Plan name as shown, for example "Pro".' },
              monthly_price_usd: nullableNumber('Price per month in USD for the default billing option shown. 0 for a free plan. Null for custom or contact-sales pricing.'),
              price_unit: nullableString('What the price is per, as shown, for example "per user/month". Null if not shown.'),
            },
            required: ['name'],
          },
        },
      },
      required: ['plans'],
    },
  },
  listing: {
    arrayField: 'items',
    keyFields: ['url', 'title'],
    schema: {
      type: 'object',
      description: 'A page that lists entries: news stories, publications, meetings, products or search results.',
      properties: {
        items: {
          type: 'array',
          description: 'Each entry in the main list, in page order. Skip navigation, ads and footer links.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Entry title or product name as shown.' },
              url: nullableString('Absolute URL the entry links to. Null if it has no link.'),
              date: nullableString('Date shown for the entry, as written on the page. Null if none.'),
              price_usd: nullableNumber('Price in USD if the entry is a product with a price, else null.'),
            },
            required: ['title'],
          },
        },
      },
      required: ['items'],
    },
  },
};
