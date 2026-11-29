/**
 * Types, constants and helpers shared by the recommendation rules.
 */

/** @typedef {{ label: string, value: number|string, unit?: string }} Metric */
/**
 * @typedef {{ id: string, category: 'health'|'activity'|'commute'|'indoor'|'community',
 *   priority: 1|2|3, title: string, action: string, why: string,
 *   impact?: { summary: string, metrics?: Metric[] } }} Recommendation
 */
/**
 * @typedef {{ profile: ReturnType<typeof import('../validation.js').validateProfile>,
 *   assessment: ReturnType<typeof import('../assessment.js').assessAir>,
 *   hourly: { time: string, pm2_5: number }[], level: number, pm25: number,
 *   sensitive: boolean, sensitiveText: string }} RuleContext
 */

export { LEVEL } from '../aqi.js';

/** Format a number for display: integers as-is, otherwise one decimal place. */
export const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Join items as natural English: "a", "a and b", "a, b and c". */
export const joinList = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
