/**
 * Types, constants and helpers shared by the recommendation rules.
 */

/** @typedef {import('../../types.js').Metric} Metric */
/** @typedef {import('../../types.js').Recommendation} Recommendation */
/**
 * Everything a rule needs to decide on recommendations for one household.
 * @typedef {{ profile: import('../../types.js').Profile, assessment: import('../../types.js').Assessment,
 *   hourly: import('../../types.js').HourlyPoint[], level: number, pm25: number,
 *   sensitive: boolean, sensitiveText: string }} RuleContext
 */

export { LEVEL } from '../aqi.js';

/**
 * Format a number for display: integers as-is, otherwise one decimal place.
 * @param {number} n
 */
export const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Join items as natural English: "a", "a and b", "a, b and c".
 * @param {string[]} items
 */
export const joinList = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
