import { indoorPm25, inhaledDoseUg, percentReduction } from '../exposure.js';
import { pm25AtHour } from '../forecast.js';
import { LEVEL, fmt } from './shared.js';

/** @typedef {import('./shared.js').RuleContext} RuleContext */
/** @typedef {import('./shared.js').Recommendation} Recommendation */

/** Typical local hour for "morning" and "evening" outdoor exercise. */
/** @type {Readonly<Partial<Record<import('../../types.js').ExerciseTime, number>>>} */
const PREFERRED_HOUR = Object.freeze({ morning: 7, evening: 18 });
/** Only suggest re-timing activity when it cuts the inhaled dose by at least this much. */
const MIN_WORTHWHILE_REDUCTION_PCT = 10;
/** Air changes per hour with windows open vs. mostly closed (indoor PM2.5 model inputs). */
const WINDOWS_OPEN_ACH = 1.0;
const WINDOWS_MOSTLY_CLOSED_ACH = 0.3;

/**
 * Activity timing, indoor exercise on severe days, and smart ventilation.
 * @param {RuleContext} ctx
 * @returns {Recommendation[]}
 */
export function activityRecs({ level, profile, assessment, hourly }) {
  /** @type {Recommendation[]} */
  const recs = [];
  const best = assessment.bestWindow;

  if (level >= LEVEL.VERY_UNHEALTHY) {
    const doseAvoided = Math.round(inhaledDoseUg(assessment.pm25, 'running', 1));
    recs.push({
      id: 'exercise-indoors',
      category: 'activity',
      priority: 1,
      title: 'Move today’s workout indoors',
      action:
        'Swap runs, cycling or sport for indoor exercise (ideally in a room with a purifier).',
      why: 'Hard exercise multiplies how much air — and smog — you breathe.',
      impact: {
        summary: `Skipping one hour of outdoor running avoids inhaling about ${doseAvoided} µg of PM2.5.`,
        metrics: [{ label: 'PM2.5 avoided per hour', value: doseAvoided, unit: 'µg' }],
      },
    });
  } else if (best && level >= LEVEL.MODERATE) {
    const preferredHour = PREFERRED_HOUR[profile.exerciseTime];
    const baseline =
      (preferredHour !== undefined ? pm25AtHour(hourly, preferredHour) : null) ?? assessment.pm25;
    const reduction = percentReduction(baseline, best.avgPm25);
    if (reduction >= MIN_WORTHWHILE_REDUCTION_PCT) {
      const when = preferredHour !== undefined ? `your usual ${profile.exerciseTime}` : 'right now';
      recs.push({
        id: 'shift-exercise',
        category: 'activity',
        priority: level >= LEVEL.SENSITIVE ? 1 : 2,
        title: `Time outdoor activity for ${best.start}–${best.end}`,
        action: `Schedule walks, play or exercise in the ${best.start}–${best.end} window instead of ${when}.`,
        why: `The forecast shows this is the cleanest daytime window (≈${fmt(best.avgPm25)} µg/m³ vs ${fmt(baseline)} µg/m³).`,
        impact: {
          summary: `Cuts the smog you inhale during that activity by about ${reduction}%.`,
          metrics: [{ label: 'Dose reduction', value: reduction, unit: '%' }],
        },
      });
    }
  }

  if (best && level >= LEVEL.SENSITIVE) {
    const open = indoorPm25({ outdoorPm25: assessment.pm25, airExchangePerHour: WINDOWS_OPEN_ACH });
    const closed = indoorPm25({
      outdoorPm25: assessment.pm25,
      airExchangePerHour: WINDOWS_MOSTLY_CLOSED_ACH,
    });
    recs.push({
      id: 'smart-ventilation',
      category: 'indoor',
      priority: 2,
      title: 'Ventilate smartly, not constantly',
      action: `Keep windows shut most of the day; air rooms for 10–15 minutes around ${best.start}–${best.end}, and always while cooking.`,
      why: 'Winter smog is trapped near the ground by temperature inversions, so outdoor air is often worst at night and early morning.',
      impact: {
        summary: `Modelled indoor PM2.5 drops from ≈${fmt(open)} to ≈${fmt(closed)} µg/m³ with windows mostly closed (${percentReduction(open, closed)}% lower).`,
        metrics: [
          { label: 'Indoor PM2.5 reduction', value: percentReduction(open, closed), unit: '%' },
        ],
      },
    });
  }
  return recs;
}
