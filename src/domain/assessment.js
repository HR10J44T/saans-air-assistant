import { computeAqi } from './aqi.js';
import { cigaretteEquivalent, WHO_PM25_24H_GUIDELINE } from './exposure.js';
import { findWindow } from './forecast.js';

/**
 * Turn normalised air-quality data into an assessment used by every downstream module.
 * Note: official AQIs use 24-hour averages; we use the latest hourly value as a
 * "right now" estimate, which is what matters for today's decisions (see README).
 *
 * @param {{ current: { pm2_5: number, pm10?: number|null }, hourly: { time: string, pm2_5: number }[] }} air
 * @param {'us'|'in'} standard
 */
export function assessAir(air, standard) {
  const pm25 = air.current.pm2_5;
  return {
    aqi: computeAqi({ pm2_5: pm25, pm10: air.current.pm10 }, standard),
    pm25,
    whoMultiple: Math.round((pm25 / WHO_PM25_24H_GUIDELINE) * 10) / 10,
    cigarettesPerDay: cigaretteEquivalent(pm25),
    bestWindow: findWindow(air.hourly, { mode: 'cleanest' }),
    worstWindow: findWindow(air.hourly, { mode: 'worst' }),
  };
}
