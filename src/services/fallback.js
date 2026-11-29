/**
 * Rule-based text used when the AI is disabled or unavailable, so every feature keeps
 * working offline. Everything here is derived from the deterministic analysis.
 */

/** @typedef {import('../types.js').Profile} Profile */
/** @typedef {import('../types.js').Assessment} Assessment */
/** @typedef {import('../types.js').Recommendation} Recommendation */
/** @typedef {{ assessment: Assessment, recommendations: Recommendation[] }} Analysis */

const MAX_MATCHED_TIPS = 2;
const MIN_KEYWORD_LENGTH = 3;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'should', 'what', 'how', 'can', 'are', 'today', 'with', 'this',
  'that', 'does', 'our', 'your', 'you', 'have', 'there', 'about', 'any', 'tips', 'best',
]); // prettier-ignore

/**
 * Everyday words mapped to the vocabulary used in recommendations.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const SYNONYMS = Object.freeze({
  mask: ['n95', 'respirator', 'mask'],
  kid: ['children', 'vulnerable'],
  kids: ['children', 'vulnerable'],
  child: ['children', 'vulnerable'],
  run: ['exercise', 'workout', 'outdoor'],
  running: ['exercise', 'workout', 'outdoor'],
  walk: ['exercise', 'outdoor', 'walks'],
  jog: ['exercise', 'workout', 'outdoor'],
  car: ['car', 'drive', 'commute'],
  drive: ['car', 'drive', 'commute'],
  office: ['commute', 'work'],
  window: ['windows', 'ventilate'],
  windows: ['windows', 'ventilate'],
  purifier: ['purifier', 'hepa', 'filter'],
  heater: ['heater', 'heating', 'coal'],
  cooking: ['cooking', 'cook', 'exhaust'],
  plants: ['plants', 'houseplants'],
});

/**
 * Summary sentence(s) for the plan card.
 * @param {Profile} profile
 * @param {Analysis} analysis
 * @returns {string}
 */
export function fallbackSummary(profile, { assessment, recommendations }) {
  const { aqi, pm25, whoMultiple, cigarettesPerDay } = assessment;
  const cigarettes =
    cigarettesPerDay >= 1 ? ` and roughly like smoking ${cigarettesPerDay} cigarettes a day` : '';
  const parts = [
    `In ${profile.location.name}, PM2.5 is ${pm25} µg/m³ — AQI ${aqi.value} (${aqi.category}), ` +
      `about ${whoMultiple}× the WHO 24-hour guideline${cigarettes}.`,
  ];
  const top = recommendations[0];
  if (top) parts.push(`Top priority: ${top.title}.${top.impact ? ` ${top.impact.summary}` : ''}`);
  return parts.join(' ');
}

/**
 * Meaningful words of a question, expanded with synonyms.
 * @param {string} question
 * @returns {string[]}
 */
export function keywords(question) {
  const words = question.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  const expanded = words
    .filter((word) => word.length >= MIN_KEYWORD_LENGTH && !STOP_WORDS.has(word))
    .flatMap((word) => [word, ...(SYNONYMS[word] ?? [])]);
  return [...new Set(expanded)];
}

/**
 * How many of the terms appear in a recommendation's text.
 * @param {Recommendation} rec
 * @param {string[]} terms
 */
const relevance = (rec, terms) => {
  const haystack = `${rec.title} ${rec.action} ${rec.why}`.toLowerCase();
  return terms.filter((term) => haystack.includes(term)).length;
};

/**
 * Keyword-matched answer built from the deterministic recommendations.
 * Falls back to the top priorities when no recommendation matches the question.
 * @param {Profile} profile
 * @param {string} question
 * @param {Analysis} analysis
 * @returns {string}
 */
export function fallbackAnswer(profile, question, { assessment, recommendations }) {
  const terms = keywords(question);
  const matched = recommendations
    .map((rec) => ({ rec, score: relevance(rec, terms) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.rec.priority - b.rec.priority)
    .slice(0, MAX_MATCHED_TIPS)
    .map(({ rec }) => rec);
  const picks = matched.length > 0 ? matched : recommendations.slice(0, MAX_MATCHED_TIPS);

  const { aqi, pm25 } = assessment;
  const lines = [
    `Right now in ${profile.location.name} the AQI is ${aqi.value} (${aqi.category}) ` +
      `with PM2.5 at ${pm25} µg/m³.`,
  ];
  for (const rec of picks) {
    lines.push(`- ${rec.title}: ${rec.action}${rec.impact ? ` ${rec.impact.summary}` : ''}`);
  }
  return lines.join('\n');
}
