import { activityRecs } from './rules/activity.js';
import { communityRecs } from './rules/community.js';
import { commuteRecs } from './rules/commute.js';
import { healthRecs } from './rules/health.js';
import { indoorRecs } from './rules/indoor.js';
import { joinList } from './rules/shared.js';

/**
 * Deterministic, explainable recommendation engine.
 * Every recommendation states WHAT to do, WHY, and (where it can be estimated) the IMPACT.
 * Each category of rules lives in its own module under ./rules.
 *
 * Priority: 1 = do today (safety-critical), 2 = high value, 3 = good habit.
 */

/** @typedef {import('./rules/shared.js').Recommendation} Recommendation */
/** @typedef {import('./rules/shared.js').RuleContext} RuleContext */

export { LEVEL } from './aqi.js';

export const CATEGORY_ORDER = Object.freeze([
  'health',
  'indoor',
  'activity',
  'commute',
  'community',
]);
const DEFAULT_LIMIT = 16;
const RULES = Object.freeze([healthRecs, activityRecs, commuteRecs, indoorRecs, communityRecs]);

/** @type {Readonly<Record<import('../types.js').HouseholdMember, string>>} */
const SENSITIVE_LABELS = Object.freeze({
  children: 'children',
  elderly: 'older adults',
  respiratory: 'anyone with asthma or lung disease',
  heart: 'anyone with heart disease',
  pregnant: 'pregnant family members',
});

/**
 * @param {RuleContext['profile']} profile
 * @param {RuleContext['assessment']} assessment
 * @param {RuleContext['hourly']} hourly
 * @returns {RuleContext}
 */
function buildContext(profile, assessment, hourly) {
  const members = /** @type {import('../types.js').HouseholdMember[]} */ (
    Object.keys(SENSITIVE_LABELS)
  );
  const sensitiveKeys = members.filter((member) => profile.household[member]);
  return {
    profile,
    assessment,
    hourly,
    level: assessment.aqi.level,
    pm25: assessment.pm25,
    sensitive: sensitiveKeys.length > 0,
    sensitiveText: joinList(sensitiveKeys.map((k) => SENSITIVE_LABELS[k])),
  };
}

/**
 * Remove an explicit `impact: undefined` key so JSON output stays clean.
 * @param {Recommendation} rec
 * @returns {Recommendation}
 */
function omitUndefinedImpact(rec) {
  if (rec.impact !== undefined) return rec;
  const { impact: _unused, ...rest } = rec;
  return rest;
}

/**
 * Order by priority, then by category so related advice stays together.
 * @param {Recommendation} a
 * @param {Recommendation} b
 */
const byPriorityThenCategory = (a, b) =>
  a.priority - b.priority ||
  CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);

/**
 * Generate prioritised, explainable recommendations.
 * @param {RuleContext['profile']} profile
 * @param {RuleContext['assessment']} assessment
 * @param {{ hourly?: RuleContext['hourly'], limit?: number }} [options]
 * @returns {Recommendation[]}
 */
export function generateRecommendations(
  profile,
  assessment,
  { hourly = [], limit = DEFAULT_LIMIT } = {},
) {
  const ctx = buildContext(profile, assessment, hourly);
  return RULES.flatMap((rule) => rule(ctx))
    .map(omitUndefinedImpact)
    .sort(byPriorityThenCategory)
    .slice(0, limit);
}
