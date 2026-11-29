/**
 * Strict parsing of the model's JSON plan. Model output is untrusted: anything that does
 * not match the expected shape is rejected so the caller can fall back to the rule engine.
 */

/** @typedef {import('../types.js').RoutineItem} RoutineItem */

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const SINGLE_DIGIT_HOUR = /^\d:\d\d$/;
const CODE_FENCE = /^```(?:json)?\s*|\s*```$/g;
const MAX_ROUTINE_ITEMS = 8;

export const MAX_SUMMARY_CHARS = 900;
export const MAX_FIELD_CHARS = 300;
export const MAX_ANSWER_CHARS = 1500;

/**
 * Shorten text to `max` characters, ending with an ellipsis when clipped.
 * @param {string} text
 * @param {number} max
 */
export const clip = (text, max) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/**
 * Normalise loose model output such as "7:00" to "07:00".
 * @param {unknown} value
 * @returns {string}
 */
const normaliseTime = (value) => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return SINGLE_DIGIT_HOUR.test(trimmed) ? `0${trimmed}` : trimmed;
};

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * @param {unknown} item
 * @returns {RoutineItem}
 */
function parseRoutineItem(item) {
  if (!isRecord(item)) throw new Error('invalid routine item');
  const time = normaliseTime(item.time);
  if (!TIME_PATTERN.test(time)) throw new Error('invalid routine time');
  const { activity, reason } = item;
  if (typeof activity !== 'string' || typeof reason !== 'string' || !activity.trim()) {
    throw new Error('invalid routine item');
  }
  return {
    time,
    activity: clip(activity.trim(), MAX_FIELD_CHARS),
    reason: clip(reason.trim(), MAX_FIELD_CHARS),
  };
}

/**
 * Parse and strictly validate the model's JSON plan. Throws on anything unexpected.
 * @param {string} text
 * @returns {{ summary: string, routine: RoutineItem[] }}
 */
export function parseAiPlan(text) {
  /** @type {unknown} */
  const json = JSON.parse(text.replace(CODE_FENCE, ''));
  if (!isRecord(json)) throw new Error('plan must be an object');
  const { summary, routine } = json;
  if (typeof summary !== 'string' || summary.trim().length === 0) {
    throw new Error('summary missing');
  }
  if (!Array.isArray(routine) || routine.length === 0) throw new Error('routine missing');

  const items = routine.slice(0, MAX_ROUTINE_ITEMS).map(parseRoutineItem);
  items.sort((a, b) => a.time.localeCompare(b.time));
  return { summary: clip(summary.trim(), MAX_SUMMARY_CHARS), routine: items };
}
