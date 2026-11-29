import {
  CAR_MODES,
  COMMUTE_MODES,
  OPEN_AIR_MODES,
  compareCommute,
  suggestAlternative,
  weeklyCommute,
} from '../emissions.js';
import { LEVEL, fmt } from './shared.js';

/** @typedef {import('./shared.js').RuleContext} RuleContext */
/** @typedef {import('./shared.js').Recommendation} Recommendation */

/**
 * Lower-emission travel, carpooling, cabin protection, cleaner routes and remote days.
 * @param {RuleContext} ctx
 * @returns {Recommendation[]}
 */
export function commuteRecs({ level, profile, assessment }) {
  /** @type {Recommendation[]} */
  const recs = [];
  const { commute } = profile;
  if (commute.mode === 'work_from_home' || commute.distanceKm <= 0 || commute.daysPerWeek <= 0) {
    return recs;
  }

  const alternative = suggestAlternative(commute.mode, commute.distanceKm, level);
  if (alternative) {
    const cmp = compareCommute(commute, alternative, assessment.pm25);
    const altLabel = COMMUTE_MODES[alternative].label.toLowerCase();
    const exposureNote =
      cmp.inhaledChangeUg <= 0
        ? `and lowers the smog you breathe on the way by ≈${Math.abs(cmp.inhaledChangeUg)} µg/week`
        : `though you would breathe ≈${cmp.inhaledChangeUg} µg/week more en route — wear an N95 and use quieter streets`;
    recs.push({
      id: 'switch-commute',
      category: 'commute',
      priority: 2,
      title: `Try ${altLabel} instead of ${COMMUTE_MODES[commute.mode].label.toLowerCase()}`,
      action: `For your ${fmt(commute.distanceKm)} km trip, switch to ${altLabel}${alternative === 'metro' ? ' or bus where a route exists' : ''} on as many days as you can.`,
      why: 'Vehicle exhaust is one of the largest local sources of winter smog in cities; fewer vehicle-km means less PM2.5 and NO₂ for everyone.',
      impact: {
        summary: `Saves ≈${fmt(cmp.co2SavedKg)} kg CO₂ and ≈${fmt(cmp.tailpipePm25SavedG)} g of tailpipe PM2.5 per week (≈${cmp.co2SavedKgPerYear} kg CO₂ a year), ${exposureNote}.`,
        metrics: [
          { label: 'CO₂ saved', value: cmp.co2SavedKg, unit: 'kg/week' },
          { label: 'Tailpipe PM2.5 saved', value: cmp.tailpipePm25SavedG, unit: 'g/week' },
        ],
      },
    });
  }

  if (CAR_MODES.includes(commute.mode)) {
    const weekly = weeklyCommute(commute, assessment.pm25);
    recs.push({
      id: 'carpool',
      category: 'commute',
      priority: 3,
      title: 'Share the ride',
      action: 'Carpool with a colleague or neighbour on the days you must drive.',
      why: 'Two people in one car halves the emissions each person is responsible for.',
      impact: {
        summary: `Sharing with one person cuts your share by ≈${fmt(weekly.co2Kg / 2)} kg CO₂ per week.`,
        metrics: [
          { label: 'CO₂ saved', value: Math.round((weekly.co2Kg / 2) * 10) / 10, unit: 'kg/week' },
        ],
      },
    });
    if (level >= LEVEL.SENSITIVE) {
      recs.push({
        id: 'car-cabin',
        category: 'commute',
        priority: 2,
        title: 'Seal the car cabin',
        action:
          'Drive with windows up and air recirculation on; replace a clogged cabin air filter (a PM2.5-rated one if available).',
        why: 'In traffic you sit in the exhaust plume of the vehicles ahead; recirculation keeps most of it out.',
      });
    }
  }

  if (OPEN_AIR_MODES.includes(commute.mode) && level >= LEVEL.SENSITIVE) {
    const weekly = weeklyCommute(commute, assessment.pm25);
    recs.push({
      id: 'cleaner-route',
      category: 'commute',
      priority: 2,
      title: 'Pick a cleaner route',
      action:
        'Use side streets, parks or service lanes away from main roads and junctions, and wear an N95 on the way.',
      why: 'Pollution falls sharply within a few dozen metres of busy roads.',
      impact: {
        summary: `At today’s levels your commute exposes you to ≈${weekly.inhaledPm25Ug} µg of PM2.5 a week; a well-fitted N95 filters most of it.`,
        metrics: [{ label: 'Weekly commute dose', value: weekly.inhaledPm25Ug, unit: 'µg' }],
      },
    });
  }

  if (level >= LEVEL.VERY_UNHEALTHY) {
    const perDay = weeklyCommute({ ...commute, daysPerWeek: 1 }, assessment.pm25);
    recs.push({
      id: 'remote-on-smog-days',
      category: 'commute',
      priority: 2,
      title: 'Work or study from home on severe days',
      action: 'If your workplace or school allows it, stay home while the smog episode lasts.',
      why: 'Avoiding the trip removes both your exposure and your contribution to traffic smog.',
      impact: {
        summary: `Each day at home avoids ≈${fmt(perDay.co2Kg)} kg CO₂ and ≈${perDay.inhaledPm25Ug} µg of inhaled PM2.5 from commuting.`,
      },
    });
  }
  return recs;
}
