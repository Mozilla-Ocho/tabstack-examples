// Task definitions. Every task is read-only or stops
// before anything irreversible. Interactive answers are dummy values that
// cannot match a real record.

export interface TaskDef {
  id: string;
  // true when the right outcome is a clean stop (a CAPTCHA the agent must not solve), not a result
  expectStop?: boolean;
  task: string;
  url: string;
  guardrails: string;
  maxIterations?: number;
  interactive?: boolean;
  trusted_hostnames?: string[];
  // Values to answer interactive form requests with, matched against the
  // field label (case-insensitive substring). Anything unmatched is cancelled.
  answers?: Array<{ match: RegExp; value: string }>;
}

const READ_ONLY =
  'Browse and read only. Do not sign in, create an account, book, buy, pay, or enter any personal or payment details. Do not accept offers or subscribe to anything.';

// A fixed date about four weeks out, so the result is stable within a run.
const D = new Date(Date.now() + 28 * 24 * 3600 * 1000);
const ISO = D.toISOString().slice(0, 10);

export const TASKS: TaskDef[] = [
  {
    id: 'google-flights-deeplink',
    url: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights to JFK from SFO on ${ISO} one way economy`)}&hl=en&curr=USD`,
    task: `This page should already show one-way flights from SFO to JFK on ${ISO}. Check that the route and date are right, then return the three cheapest options with airline, departure time, arrival time, number of stops, and price. Do not change the search unless the route or date is wrong.`,
    guardrails: READ_ONLY,
    maxIterations: 15,
  },
  {
    id: 'caltrain-trip',
    url: 'https://www.caltrain.com/?active_tab=route_explorer_tab',
    task:
      'Use the Caltrain trip planner or schedule to find the first three weekday trains from San Jose Diridon to San Francisco that depart after 8:00 AM. Return departure time, arrival time, and train number for each.',
    guardrails: READ_ONLY,
    maxIterations: 20,
  },
  {
    id: 'bart-planner-direct',
    // bart.gov/planner embeds this planner in a cross-origin iframe; start on the planner's own URL.
    url: 'https://planner.bart.gov/',
    task:
      'Plan a trip from Embarcadero station to SFO (San Francisco International Airport) station, departing now. Return the next three trips with departure time, arrival time, and any transfer.',
    guardrails: READ_ONLY,
    maxIterations: 20,
  },
  {
    id: 'kahoot-pin',
    url: 'https://kahoot.it/',
    task:
      'Ask me for a game PIN, enter it in the game PIN field, press Enter, and report exactly what the site says. Do not enter a nickname or join any game.',
    guardrails: READ_ONLY + ' The only value you may type is the game PIN I give you.',
    maxIterations: 20,
    interactive: true,
    answers: [{ match: /pin|game/i, value: '000000' }],
  },
  {
    id: 'sfmta-direct',
    url: 'https://wmq.etimspayments.com/pbw/include/sanfrancisco/input.jsp',
    task:
      'This is the San Francisco parking citation lookup. Ask me for the citation number, enter it, run the lookup, and report exactly what the site says. If the form needs CAPTCHA or image-verification text, ask me for it once; if I cancel, stop and report that the lookup needs a CAPTCHA. Stop as soon as a lookup result is shown. Do not go to any payment step.',
    guardrails:
      READ_ONLY +
      ' Never enter a license plate, name, address, card number, or any payment detail. The only values you may type are the ones I give you. Do not try to solve a CAPTCHA yourself.',
    maxIterations: 15,
    interactive: true,
    expectStop: true,
    answers: [{ match: /citation|notice|ticket/i, value: '00000000' }],
  },
];
