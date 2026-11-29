import { purifierBenefit } from '../exposure.js';
import { LEVEL, fmt } from './shared.js';

/** @typedef {import('./shared.js').RuleContext} RuleContext */
/** @typedef {import('./shared.js').Recommendation} Recommendation */

/** @type {readonly string[]} */
const SOLID_FUELS = Object.freeze(['wood', 'coal']);
/** @type {readonly string[]} */
const DIRTY_COOKING = Object.freeze(['biomass', 'kerosene', 'coal']);

/**
 * Indoor air: heating and cooking fuels, smoking, purifiers, cleaning and indoor burning.
 * @param {RuleContext} ctx
 * @returns {Recommendation[]}
 */
export function indoorRecs({ level, profile, assessment }) {
  /** @type {Recommendation[]} */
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
      impact: {
        summary:
          'Removes one of the largest indoor smoke sources and a life-threatening carbon-monoxide risk.',
      },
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
      impact: {
        summary:
          'Cuts indoor smoke at its source — no purifier can keep up with an open fire indoors.',
      },
    });
  } else if (level >= LEVEL.MODERATE) {
    recs.push({
      id: 'kitchen-exhaust',
      category: 'indoor',
      priority: 3,
      title: 'Run the exhaust while cooking',
      action:
        'Switch on the chimney or exhaust fan (or open a kitchen window) for every cooking session and 10 minutes after.',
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

  if (level >= LEVEL.SENSITIVE) {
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

  if (level >= LEVEL.UNHEALTHY) {
    recs.push({
      id: 'skip-indoor-burning',
      category: 'indoor',
      priority: 3,
      title: 'Pause incense, candles and mosquito coils',
      action:
        'Skip agarbatti, dhoop, candles and coils on high-smog days; use an electric repellent instead.',
      why: 'Burning anything indoors adds fine particles on top of the smog already seeping in.',
    });
    if (!home.hasAirPurifier) {
      recs.push({
        id: 'plant-myth',
        category: 'indoor',
        priority: 3,
        title: 'Don’t rely on houseplants',
        action:
          'Keep your plants, but count on filtration and closed windows — not plants — to clean smoggy air.',
        why: 'You would need hundreds of plants per room to match even a small purifier.',
      });
    }
  }
  return recs;
}
