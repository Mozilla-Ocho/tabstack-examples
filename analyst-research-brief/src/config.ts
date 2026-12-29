// The analyst question and the extraction schemas.
export const QUESTION =
  process.env.QUESTION ??
  [
    'Prepare a meeting-prep brief for an investment analyst on the surgical robotics market and Intuitive Surgical (NASDAQ: ISRG).',
    'Cover: (1) market size estimates for the surgical robotics market, each with the year, the value, the forecast CAGR and the firm that published it;',
    '(2) the main competitors to Intuitive Surgical, with their robotic systems and regulatory or commercial status;',
    "(3) Intuitive Surgical's most recently reported quarter: revenue, GAAP net income, diluted EPS, worldwide da Vinci procedure growth, da Vinci systems placed, installed base, and full-year procedure growth guidance.",
    'Cite a source for every figure.',
  ].join(' ');

export const COMPANY_IR_HOME = process.env.COMPANY_IR_HOME ?? 'https://isrg.intuitive.com/';

export const RELEASES_SCHEMA = {
  type: 'object',
  properties: {
    releases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          date: { type: 'string', description: 'Release date as shown on the page' },
          url: { type: 'string', description: 'Absolute link to the release' },
        },
      },
    },
  },
};

export const MARKET_SCHEMA = {
  type: 'object',
  properties: {
    market_size_estimates: {
      type: 'array',
      description: 'Every market size figure stated on the page for surgical robotics or robotic surgery systems. Leave empty if the page states none.',
      items: {
        type: 'object',
        properties: {
          market_name: { type: 'string', description: 'The market as the page names it, e.g. "global surgical robotics market"' },
          scope: { type: 'string', enum: ['whole market', 'segment', 'region or country', 'company revenue'], description: 'whole market = the total surgical robotics market; segment = a product, application or end-user slice; region or country = a geographic slice; company revenue = one company\'s sales, not a market size' },
          segment: { type: 'string', description: 'The segment, region or company the value covers, if scope is not whole market' },
          geography: { type: 'string', description: 'Global, US, North America, etc.' },
          value: { type: 'number', description: 'The number as stated, without the unit' },
          unit: { type: 'string', description: 'Unit of value, e.g. "USD billion" or "USD million"' },
          year: { type: 'integer', description: 'The year the value applies to' },
          is_forecast: { type: 'boolean', description: 'true if the value is a projection for a future year' },
          cagr_percent: { type: 'number', description: 'Compound annual growth rate stated with this estimate, in percent' },
          forecast_period: { type: 'string', description: 'e.g. "2025-2032"' },
          publisher: { type: 'string', description: 'The research firm or organization that published the estimate. If the page is the research firm\'s own report page, use that firm\'s name.' },
        },
      },
    },
    companies_named: {
      type: 'array',
      description: 'Companies the page names as makers of surgical robots',
      items: {
        type: 'object',
        properties: {
          company: { type: 'string' },
          systems: { type: 'string', description: 'Robotic system names the page gives for this company' },
        },
      },
    },
  },
};

export const FINANCIALS_SCHEMA = {
  type: 'object',
  properties: {
    period_label: { type: 'string', description: 'The fiscal period reported, e.g. "Q3 2026"' },
    period_end_date: { type: 'string' },
    revenue_usd_millions: { type: 'number', description: 'Total worldwide revenue for the quarter, in USD millions' },
    revenue_growth_pct: { type: 'number', description: 'Year-over-year revenue growth for the quarter, percent' },
    gaap_net_income_usd_millions: { type: 'number', description: 'GAAP net income attributable to the company for the quarter, in USD millions' },
    gaap_diluted_eps_usd: { type: 'number' },
    non_gaap_diluted_eps_usd: { type: 'number' },
    worldwide_procedure_growth_pct: { type: 'number', description: 'Year-over-year growth in worldwide da Vinci procedures for the quarter, percent' },
    systems_placed: { type: 'integer', description: 'da Vinci surgical systems placed in the quarter' },
    installed_base_systems: { type: 'integer', description: 'da Vinci installed base at quarter end, number of systems' },
    full_year_procedure_growth_guidance: { type: 'string', description: 'Full-year worldwide da Vinci procedure growth guidance as stated, e.g. "17% to 17.5%"' },
  },
};
