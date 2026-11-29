import { LEVEL } from './shared.js';

/** @typedef {import('./shared.js').RuleContext} RuleContext */
/** @typedef {import('./shared.js').Recommendation} Recommendation */

/**
 * Community actions that reduce smog for everyone.
 * @param {RuleContext} ctx
 * @returns {Recommendation[]}
 */
export function communityRecs({ level }) {
  if (level < LEVEL.SENSITIVE) return [];
  return [
    {
      id: 'no-open-burning',
      category: 'community',
      priority: 3,
      title: 'Stop and report open burning',
      action:
        'Never burn leaves, garbage or crop waste; report open fires to your city or state pollution control board, and give night guards an electric heater instead of a bonfire.',
      why: 'Open burning is a major and avoidable winter smog source that affects the whole neighbourhood.',
    },
  ];
}
