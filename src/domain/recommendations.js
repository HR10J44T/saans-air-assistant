import { COMMUTE_MODES, CAR_MODES, OPEN_AIR_MODES, compareCommute, suggestAlternative, weeklyCommute } from './emissions.js';
import { indoorPm25, inhaledDoseUg, percentReduction, purifierBenefit } from './exposure.js';
import { pm25AtHour } from './forecast.js';

/**
 * Deterministic, explainable recommendation engine.
 * Every recommendation states WHAT to do, WHY, and (where it can be estimated) the IMPACT.
 *
 * Priority: 1 = do today (safety-critical), 2 = high value, 3 = good habit.
 */

/** @typedef {{ label: string, value: number|string, unit?: string }} Metric */
/**
 * @typedef {{ id: string, category: 'health'|'activity'|'commute'|'indoor'|'community',
 *   priority: 1|2|3, title: string, action: string, why: string,
 *   impact?: { summary: string, metrics?: Metric[] } }} Recommendation
 */

export const CATEGORY_ORDER = Object.freeze(['health', 'indoor', 'activity', 'commute', 'community']);

const SENSITIVE_LABELS = Object.freeze({
  children: 'children',
  elderly: 'older adults',
  respiratory: 'anyone with asthma or lung disease',
  heart: 'anyone with heart disease',
  pregnant: 'pregnant family members',
});

const PREFERRED_HOUR = Object.freeze({ morning: 7, evening: 18 });
const SOLID_FUELS = Object.freeze(['wood', 'coal']);
const DIRTY_COOKING = Object.freeze(['biomass', 'kerosene', 'coal']);

const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const joinList = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/**
 * @param {ReturnType<typeof import('./validation.js').validateProfile>} profile
 * @param {ReturnType<typeof import('./assessment.js').assessAir>} assessment
 * @param {{ time: string, pm2_5: number }[]} hourly
 */
function buildContext(profile, assessment, hourly) {
  const sensitiveKeys = Object.keys(SENSITIVE_LABELS).filter((k) => profile.household[k]);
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

/** @returns {Recommendation[]} */
function healthRecs({ level, sensitive, sensitiveText, profile, assessment }) {
  const recs = [];
  if (level === 0) {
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

  if (level >= 3 || (sensitive && level >= 2)) {
    recs.push({
      id: 'wear-n95',
      category: 'health',
      priority: level >= 3 ? 1 : 2,
      title: 'Wear a well-fitted N95/FFP2 mask outdoors',
      action: 'Use an N95, KN95 or FFP2 respirator that seals around the nose and chin whenever you step out.',
      why: 'Fine particles pass straight through cloth masks and gaps; a sealed respirator is what actually filters smog.',
      impact: { summary: 'Certified N95/FFP2 respirators filter at least 94–95% of fine particles when fitted well.' },
    });
  }

  if (sensitive && level >= 2) {
    const worst = assessment.worstWindow;
    recs.push({
      id: 'protect-sensitive',
      category: 'health',
      priority: level >= 3 ? 1 : 2,
      title: 'Shield the most vulnerable in your home',
      action: `Keep ${sensitiveText} indoors${worst ? `, especially between ${worst.start} and ${worst.end}` : ''}, and postpone strenuous outdoor play or walks.`,
      why: 'Their lungs and hearts react to smaller doses of PM2.5, and children breathe more air per kilogram of body weight.',
      impact: worst
        ? { summary: `The forecast peak (${worst.start}–${worst.end}) averages ${fmt(worst.avgPm25)} µg/m³ of PM2.5.` }
        : undefined,
    });
  }

  if (profile.household.respiratory && level >= 2) {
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

/** @returns {Recommendation[]} */
function activityRecs({ level, profile, assessment, hourly }) {
  const recs = [];
  const best = assessment.bestWindow;

  if (level >= 4) {
    const doseAvoided = Math.round(inhaledDoseUg(assessment.pm25, 'running', 1));
    recs.push({
      id: 'exercise-indoors',
      category: 'activity',
      priority: 1,
      title: 'Move today’s workout indoors',
      action: 'Swap runs, cycling or sport for indoor exercise (ideally in a room with a purifier).',
      why: 'Hard exercise multiplies how much air — and smog — you breathe.',
      impact: {
        summary: `Skipping one hour of outdoor running avoids inhaling about ${doseAvoided} µg of PM2.5.`,
        metrics: [{ label: 'PM2.5 avoided per hour', value: doseAvoided, unit: 'µg' }],
      },
    });
  } else if (best && level >= 1) {
    const preferredHour = PREFERRED_HOUR[profile.exerciseTime];
    const baseline = (preferredHour !== undefined ? pm25AtHour(hourly, preferredHour) : null) ?? assessment.pm25;
    const reduction = percentReduction(baseline, best.avgPm25);
    if (reduction >= 10) {
      const when = preferredHour !== undefined ? `your usual ${profile.exerciseTime}` : 'right now';
      recs.push({
        id: 'shift-exercise',
        category: 'activity',
        priority: level >= 2 ? 1 : 2,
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

  if (best && level >= 2) {
    const open = indoorPm25({ outdoorPm25: assessment.pm25, airExchangePerHour: 1.0 });
    const closed = indoorPm25({ outdoorPm25: assessment.pm25, airExchangePerHour: 0.3 });
    recs.push({
      id: 'smart-ventilation',
      category: 'indoor',
      priority: 2,
      title: 'Ventilate smartly, not constantly',
      action: `Keep windows shut most of the day; air rooms for 10–15 minutes around ${best.start}–${best.end}, and always while cooking.`,
      why: 'Winter smog is trapped near the ground by temperature inversions, so outdoor air is often worst at night and early morning.',
      impact: {
        summary: `Modelled indoor PM2.5 drops from ≈${fmt(open)} to ≈${fmt(closed)} µg/m³ with windows mostly closed (${percentReduction(open, closed)}% lower).`,
        metrics: [{ label: 'Indoor PM2.5 reduction', value: percentReduction(open, closed), unit: '%' }],
      },
    });
  }
  return recs;
}

/** @returns {Recommendation[]} */
function commuteRecs({ level, profile, assessment }) {
  const recs = [];
  const { commute } = profile;
  if (commute.mode === 'work_from_home' || commute.distanceKm <= 0 || commute.daysPerWeek <= 0) return recs;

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
        metrics: [{ label: 'CO₂ saved', value: Math.round((weekly.co2Kg / 2) * 10) / 10, unit: 'kg/week' }],
      },
    });
    if (level >= 2) {
      recs.push({
        id: 'car-cabin',
        category: 'commute',
        priority: 2,
        title: 'Seal the car cabin',
        action: 'Drive with windows up and air recirculation on; replace a clogged cabin air filter (a PM2.5-rated one if available).',
        why: 'In traffic you sit in the exhaust plume of the vehicles ahead; recirculation keeps most of it out.',
      });
    }
  }

  if (OPEN_AIR_MODES.includes(commute.mode) && level >= 2) {
    const weekly = weeklyCommute(commute, assessment.pm25);
    recs.push({
      id: 'cleaner-route',
      category: 'commute',
      priority: 2,
      title: 'Pick a cleaner route',
      action: 'Use side streets, parks or service lanes away from main roads and junctions, and wear an N95 on the way.',
      why: 'Pollution falls sharply within a few dozen metres of busy roads.',
      impact: {
        summary: `At today’s levels your commute exposes you to ≈${weekly.inhaledPm25Ug} µg of PM2.5 a week; a well-fitted N95 filters most of it.`,
        metrics: [{ label: 'Weekly commute dose', value: weekly.inhaledPm25Ug, unit: 'µg' }],
      },
    });
  }

  if (level >= 4) {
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

/** @returns {Recommendation[]} */
function indoorRecs({ level, profile, assessment }) {
  const recs = [];
  const { home } = profile;

  if (SOLID_FUELS.includes(home.heating) || home.heating === 'kerosene') {
    recs.push({
      id: 'unsafe-heating',
      category: 'indoor',
      priority: 1,
      title: 'Never burn coal, wood or kerosene in a closed room',
      action:
        'Stop using angithis, braziers or unvented heaters indoors — especially while sleeping. Switch to an electric heater or heat pump.',
      why: 'These release carbon monoxide, which is odourless and can kill, plus large amounts of PM2.5 right where you breathe.',
      impact: { summary: 'Removes one of the largest indoor smoke sources and a life-threatening carbon-monoxide risk.' },
    });
  }

  if (DIRTY_COOKING.includes(home.cookingFuel)) {
    recs.push({
      id: 'clean-cooking',
      category: 'indoor',
      priority: 1,
      title: 'Move to cleaner cooking fuel',
      action:
        'Switch from solid fuel or kerosene to LPG, piped gas or induction; until then cook with a chimney/exhaust fan running and keep children away from the stove.',
      why: 'The WHO ranks household solid-fuel smoke among the biggest health risks from air pollution.',
      impact: { summary: 'Cuts indoor smoke at its source — no purifier can keep up with an open fire indoors.' },
    });
  } else if (level >= 1) {
    recs.push({
      id: 'kitchen-exhaust',
      category: 'indoor',
      priority: 3,
      title: 'Run the exhaust while cooking',
      action: 'Switch on the chimney or exhaust fan (or open a kitchen window) for every cooking session and 10 minutes after.',
      why: 'Gas flames and frying release NO₂ and fine particles that build up quickly in closed winter homes.',
    });
  }

  if (home.smokingIndoors) {
    recs.push({
      id: 'no-indoor-smoking',
      category: 'indoor',
      priority: 1,
      title: 'Take smoking outside the home',
      action: 'Make the home and car smoke-free; smoke only outdoors, away from doors and windows.',
      why: 'Indoor smoking can push PM2.5 well above outdoor smog levels and harms everyone in the room.',
    });
  }

  if (level >= 2) {
    const benefit = purifierBenefit(assessment.pm25, home.roomAreaM2);
    const metrics = [
      { label: 'Modelled indoor PM2.5 without purifier', value: benefit.without, unit: 'µg/m³' },
      { label: 'With purifier', value: benefit.with, unit: 'µg/m³' },
    ];
    recs.push(
      home.hasAirPurifier
        ? {
            id: 'purifier-use',
            category: 'indoor',
            priority: 2,
            title: 'Run your purifier where you sleep',
            action:
              'Keep the purifier in the bedroom with the door closed, on high for an hour before bed, and replace the filter on schedule.',
            why: 'You spend about a third of the day asleep; a closed clean room is where a purifier works best.',
            impact: {
              summary: `For a ${fmt(home.roomAreaM2)} m² room a ~${benefit.cadr} m³/h purifier can cut indoor PM2.5 by about ${benefit.reductionPct}% (modelled).`,
              metrics,
            },
          }
        : {
            id: 'clean-room',
            category: 'indoor',
            priority: 2,
            title: 'Create one clean room',
            action: `Get a HEPA purifier with CADR ≈${benefit.cadr} m³/h for the bedroom — or build a low-cost DIY box-fan filter (four MERV-13 filters taped to a box fan).`,
            why: 'Filtering one closed room gives the family a refuge, especially at night.',
            impact: {
              summary: `For a ${fmt(home.roomAreaM2)} m² room this can cut indoor PM2.5 by about ${benefit.reductionPct}% (modelled; real rooms leak more).`,
              metrics,
            },
          },
    );
    recs.push({
      id: 'wet-cleaning',
      category: 'indoor',
      priority: 3,
      title: 'Wet-mop instead of sweeping',
      action: 'Damp-dust surfaces and wet-mop floors; avoid dry sweeping and dusting on smog days.',
      why: 'Settled smog particles are kicked back into the air by brooms and dusters.',
    });
  }

  if (level >= 3) {
    recs.push({
      id: 'skip-indoor-burning',
      category: 'indoor',
      priority: 3,
      title: 'Pause incense, candles and mosquito coils',
      action: 'Skip agarbatti, dhoop, candles and coils on high-smog days; use an electric repellent instead.',
      why: 'Burning anything indoors adds fine particles on top of the smog already seeping in.',
    });
    if (!home.hasAirPurifier) {
      recs.push({
        id: 'plant-myth',
        category: 'indoor',
        priority: 3,
        title: 'Don’t rely on houseplants',
        action: 'Keep your plants, but count on filtration and closed windows — not plants — to clean smoggy air.',
        why: 'You would need hundreds of plants per room to match even a small purifier.',
      });
    }
  }
  return recs;
}

/** @returns {Recommendation[]} */
function communityRecs({ level }) {
  if (level < 2) return [];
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

/**
 * Generate prioritised, explainable recommendations.
 * @param {ReturnType<typeof import('./validation.js').validateProfile>} profile
 * @param {ReturnType<typeof import('./assessment.js').assessAir>} assessment
 * @param {{ hourly?: { time: string, pm2_5: number }[], limit?: number }} [options]
 * @returns {Recommendation[]}
 */
export function generateRecommendations(profile, assessment, { hourly = [], limit = 16 } = {}) {
  const ctx = buildContext(profile, assessment, hourly);
  const all = [...healthRecs(ctx), ...activityRecs(ctx), ...commuteRecs(ctx), ...indoorRecs(ctx), ...communityRecs(ctx)];
  return all
    .map((rec) => (rec.impact === undefined ? omitImpact(rec) : rec))
    .sort((a, b) => a.priority - b.priority || CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
    .slice(0, limit);
}

/** Remove an explicit `impact: undefined` key so JSON output stays clean. */
function omitImpact(rec) {
  const { impact: _unused, ...rest } = rec;
  return rest;
}
