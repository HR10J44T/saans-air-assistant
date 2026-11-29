import { LEVEL, fmt } from './shared.js';

/** @typedef {import('./shared.js').RuleContext} RuleContext */
/** @typedef {import('./shared.js').Recommendation} Recommendation */

/**
 * Health protection: masks, sensitive household members, respiratory action plans.
 * @param {RuleContext} ctx
 * @returns {Recommendation[]}
 */
export function healthRecs({ level, sensitive, sensitiveText, profile, assessment }) {
  /** @type {Recommendation[]} */
  const recs = [];
  if (level === LEVEL.GOOD) {
    recs.push({
      id: 'good-air-day',
      category: 'health',
      priority: 3,
      title: 'Clean-air day — make the most of it',
      action: 'Open windows to flush indoor air and plan outdoor activity today.',
      why: `PM2.5 is ${fmt(assessment.pm25)} µg/m³, within the WHO 24-hour guideline.`,
    });
    return recs;
  }

  if (level >= LEVEL.UNHEALTHY || (sensitive && level >= LEVEL.SENSITIVE)) {
    recs.push({
      id: 'wear-n95',
      category: 'health',
      priority: level >= LEVEL.UNHEALTHY ? 1 : 2,
      title: 'Wear a well-fitted N95/FFP2 mask outdoors',
      action:
        'Use an N95, KN95 or FFP2 respirator that seals around the nose and chin whenever you step out.',
      why: 'Fine particles pass straight through cloth masks and gaps; a sealed respirator is what actually filters smog.',
      impact: {
        summary:
          'Certified N95/FFP2 respirators filter at least 94–95% of fine particles when fitted well.',
      },
    });
  }

  if (sensitive && level >= LEVEL.SENSITIVE) {
    const worst = assessment.worstWindow;
    recs.push({
      id: 'protect-sensitive',
      category: 'health',
      priority: level >= LEVEL.UNHEALTHY ? 1 : 2,
      title: 'Shield the most vulnerable in your home',
      action: `Keep ${sensitiveText} indoors${worst ? `, especially between ${worst.start} and ${worst.end}` : ''}, and postpone strenuous outdoor play or walks.`,
      why: 'Their lungs and hearts react to smaller doses of PM2.5, and children breathe more air per kilogram of body weight.',
      impact: worst
        ? {
            summary: `The forecast peak (${worst.start}–${worst.end}) averages ${fmt(worst.avgPm25)} µg/m³ of PM2.5.`,
          }
        : undefined,
    });
  }

  if (profile.household.respiratory && level >= LEVEL.SENSITIVE) {
    recs.push({
      id: 'respiratory-plan',
      category: 'health',
      priority: 1,
      title: 'Keep the asthma / COPD plan within reach',
      action:
        'Carry reliever inhalers, take preventers as prescribed and contact a doctor if breathlessness, wheeze or chest tightness increases.',
      why: 'Smog episodes are a common trigger for flare-ups; acting early prevents emergencies.',
    });
  }
  return recs;
}
