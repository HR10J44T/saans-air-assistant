import { LEVEL } from './aqi.js';
import { COMMUTE_MODES, suggestAlternative } from './emissions.js';

/**
 * Deterministic "low-exposure day" routine. Used as the plan when the AI is disabled
 * or fails, and given to the AI as grounding so its routine stays consistent.
 *
 * @param {ReturnType<typeof import('./validation.js').validateProfile>} profile
 * @param {ReturnType<typeof import('./assessment.js').assessAir>} assessment
 * @returns {{ time: string, activity: string, reason: string }[]}
 */
export function buildDailyRoutine(profile, assessment) {
  const { level } = assessment.aqi;
  const { bestWindow: best, worstWindow: worst } = assessment;
  const { commute, home } = profile;
  const items = [];

  items.push(
    level >= LEVEL.SENSITIVE
      ? {
          time: '06:30',
          activity: home.hasAirPurifier
            ? 'Keep windows shut and switch the purifier to high in the main room.'
            : 'Keep windows and doors shut while morning smog is trapped near the ground.',
          reason: 'Early-morning inversions hold smog close to the ground in winter.',
        }
      : {
          time: '07:00',
          activity: 'Open windows for 15 minutes to refresh indoor air.',
          reason: 'Outdoor air is relatively clean right now.',
        },
  );

  if (commute.mode !== 'work_from_home' && commute.daysPerWeek > 0 && commute.distanceKm > 0) {
    const alt = suggestAlternative(commute.mode, commute.distanceKm, level);
    const how = alt
      ? `Commute by ${COMMUTE_MODES[alt].label.toLowerCase()} if you can`
      : `Commute by ${COMMUTE_MODES[commute.mode].label.toLowerCase()}`;
    items.push({
      time: '08:30',
      activity: `${how}${level >= LEVEL.SENSITIVE ? ', wearing an N95' : ''}.`,
      reason: alt
        ? 'Lower-emission travel cuts the smog you add and, often, the smog you breathe.'
        : 'Your current mode is already low-emission.',
    });
  }

  if (best) {
    items.push({
      time: best.start,
      activity:
        level >= LEVEL.VERY_UNHEALTHY
          ? 'Air the home for 10 minutes; keep exercise indoors today.'
          : `Best time for outdoor exercise, errands or children’s play (until ${best.end}); air the home briefly.`,
      reason: `Cleanest forecast window today (≈${best.avgPm25} µg/m³ PM2.5).`,
    });
  }

  if (worst && level >= LEVEL.SENSITIVE && worst.start !== best?.start) {
    items.push({
      time: worst.start,
      activity: `Stay indoors with windows closed until ${worst.end}.`,
      reason: `Forecast smog peak (≈${worst.avgPm25} µg/m³ PM2.5).`,
    });
  }

  items.push({
    time: '19:30',
    activity: 'Cook with the chimney or exhaust fan running; skip incense and candles.',
    reason: 'Cooking and burning add indoor particles on top of outdoor smog.',
  });

  items.push({
    time: '22:00',
    activity: home.hasAirPurifier
      ? 'Move the purifier to the bedroom, close the door and sleep in the clean room.'
      : 'Close the bedroom door and windows; use a DIY box-fan filter if you have one.',
    reason: 'A closed, filtered bedroom protects you for the 7–9 hours you sleep.',
  });

  return items.sort((a, b) => a.time.localeCompare(b.time));
}
