/**
 * Helpers over an hourly forecast: [{ time: "YYYY-MM-DDTHH:MM" (local), pm2_5: number }].
 */

/** @param {string} isoLocal */
export const hourOf = (isoLocal) => Number(isoLocal.slice(11, 13));

/** @param {number} hour */
const label = (hour) => `${String(hour % 24).padStart(2, '0')}:00`;

/**
 * Find the daytime window with the lowest (or highest) mean PM2.5.
 * @param {{ time: string, pm2_5: number }[]} hourly
 * @param {{ mode?: 'cleanest'|'worst', fromHour?: number, toHour?: number, durationHours?: number, horizonHours?: number }} [options]
 * @returns {{ start: string, end: string, startTime: string, avgPm25: number } | null}
 */
export function findWindow(
  hourly,
  { mode = 'cleanest', fromHour = 6, toHour = 22, durationHours = 2, horizonHours = 24 } = {},
) {
  if (!Array.isArray(hourly) || hourly.length < durationHours) return null;
  const horizon = hourly.slice(0, horizonHours);
  let best = null;

  for (let i = 0; i + durationHours <= horizon.length; i += 1) {
    const slice = horizon.slice(i, i + durationHours);
    const startHour = hourOf(slice[0].time);
    if (startHour < fromHour || startHour + durationHours > toHour) continue;
    const avg = slice.reduce((sum, h) => sum + h.pm2_5, 0) / durationHours;
    const better = !best || (mode === 'cleanest' ? avg < best.avg : avg > best.avg);
    if (better) best = { avg, startHour, startTime: slice[0].time };
  }

  if (!best) return null;
  return {
    start: label(best.startHour),
    end: label(best.startHour + durationHours),
    startTime: best.startTime,
    avgPm25: Math.round(best.avg * 10) / 10,
  };
}

/**
 * PM2.5 at the next occurrence of a given local hour within the horizon.
 * @param {{ time: string, pm2_5: number }[]} hourly
 * @param {number} hour 0–23
 * @param {number} [horizonHours]
 * @returns {number | null}
 */
export function pm25AtHour(hourly, hour, horizonHours = 24) {
  const match = (hourly ?? []).slice(0, horizonHours).find((h) => hourOf(h.time) === hour);
  return match ? match.pm2_5 : null;
}
