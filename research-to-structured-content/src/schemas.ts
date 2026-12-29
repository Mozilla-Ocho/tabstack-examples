// Output schemas, kept to a plain JSON Schema subset (objects, arrays, strings, integers, required).
const STR = { type: 'string' };

export const outlineSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['working_title', 'angle', 'audience', 'target_keyword', 'sections', 'faq'],
  properties: {
    working_title: { type: 'string', description: 'Draft article title, under 70 characters' },
    angle: { type: 'string', description: 'One sentence: the point of view the article takes' },
    audience: STR,
    target_keyword: STR,
    sections: {
      type: 'array', minItems: 4, maxItems: 7,
      items: {
        type: 'object', additionalProperties: false, required: ['heading', 'purpose', 'key_points'],
        properties: {
          heading: STR,
          purpose: { type: 'string', description: 'What this section does for the reader, one sentence' },
          key_points: {
            type: 'array', minItems: 1, maxItems: 4,
            items: {
              type: 'object', additionalProperties: false, required: ['claim', 'source_ids'],
              properties: {
                claim: { type: 'string', description: 'A factual claim taken from the research notes' },
                source_ids: { type: 'array', minItems: 1, items: { type: 'integer' }, description: 'Numbers of the SOURCES entries that support the claim' },
              },
            },
          },
        },
      },
    },
    faq: {
      type: 'array', minItems: 2, maxItems: 4,
      items: { type: 'object', additionalProperties: false, required: ['question', 'answer'], properties: { question: STR, answer: STR } },
    },
  },
};

export const briefSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['working_title', 'angle', 'audience', 'target_keyword', 'key_points', 'outline', 'slide_plan', 'faq'],
  properties: {
    working_title: STR,
    angle: { type: 'string', description: 'One sentence: what a new piece based on this page would argue' },
    audience: STR,
    target_keyword: STR,
    key_points: {
      type: 'array', minItems: 3, maxItems: 6,
      items: {
        type: 'object', additionalProperties: false, required: ['point', 'supporting_quote'],
        properties: {
          point: { type: 'string', description: 'The point in your own words' },
          supporting_quote: { type: 'string', description: 'One sentence copied word for word from the page that supports the point' },
        },
      },
    },
    outline: {
      type: 'array', minItems: 4, maxItems: 8,
      items: { type: 'object', additionalProperties: false, required: ['heading', 'summary'], properties: { heading: STR, summary: STR } },
    },
    slide_plan: {
      type: 'array', minItems: 5, maxItems: 8,
      items: { type: 'object', additionalProperties: false, required: ['slide_title', 'bullets'], properties: { slide_title: STR, bullets: { type: 'array', minItems: 1, maxItems: 4, items: STR } } },
    },
    faq: {
      type: 'array', minItems: 2, maxItems: 4,
      items: { type: 'object', additionalProperties: false, required: ['question', 'answer'], properties: { question: STR, answer: STR } },
    },
  },
};
