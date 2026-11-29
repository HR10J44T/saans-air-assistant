import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { compareCommute, suggestAlternative, weeklyCommute } from '../src/domain/emissions.js';
import {
  cigaretteEquivalent,
  indoorPm25,
  inhaledDoseUg,
  percentReduction,
  purifierBenefit,
  recommendedCadr,
} from '../src/domain/exposure.js';
import { findWindow, pm25AtHour } from '../src/domain/forecast.js';

describe('exposure model', () => {
  it('computes inhaled dose from concentration × breathing rate × time', () => {
    assert.equal(inhaledDoseUg(100, 'running', 1), 300);
    assert.equal(inhaledDoseUg(100, 'rest', 2), 100);
    assert.equal(inhaledDoseUg(-5, 'rest', 1), 0);
    assert.throws(() => inhaledDoseUg(10, /** @type {any} */ ('flying'), 1), RangeError);
  });

  it('converts PM2.5 to cigarette equivalents (22 µg/m³ ≈ 1/day)', () => {
    assert.equal(cigaretteEquivalent(22), 1);
    assert.equal(cigaretteEquivalent(220), 10);
    assert.equal(cigaretteEquivalent(22, 12), 0.5);
  });

  it('models indoor PM2.5 lower with fewer air changes and with filtration', () => {
    const open = indoorPm25({ outdoorPm25: 200, airExchangePerHour: 1 });
    const closed = indoorPm25({ outdoorPm25: 200, airExchangePerHour: 0.3 });
    const filtered = indoorPm25({ outdoorPm25: 200, airExchangePerHour: 0.3, cadrM3PerHour: 160 });
    assert.ok(open > closed && closed > filtered);
    assert.ok(open < 200, 'indoor stays below outdoor without indoor sources');
  });

  it('accounts for indoor sources', () => {
    assert.ok(indoorPm25({ outdoorPm25: 50, indoorSourceUgPerHour: 20_000 }) > 50);
  });

  it('sizes purifiers to ~5 air changes per hour and reports the benefit', () => {
    assert.equal(recommendedCadr(12), 162);
    const benefit = purifierBenefit(200, 12);
    assert.ok(benefit.reductionPct > 70 && benefit.reductionPct < 100);
    assert.ok(benefit.with < benefit.without);
  });

  it('computes percent reduction safely', () => {
    assert.equal(percentReduction(100, 25), 75);
    assert.equal(percentReduction(0, 10), 0);
  });
});

describe('commute emissions', () => {
  it('computes weekly round-trip footprint', () => {
    const w = weeklyCommute({ mode: 'car_petrol', distanceKm: 10, daysPerWeek: 5 }, 100);
    assert.equal(w.weeklyKm, 100);
    assert.equal(w.co2Kg, 17);
    assert.equal(w.tailpipePm25G, 0.4);
    assert.ok(w.inhaledPm25Ug > 0);
  });

  it('treats working from home as zero travel', () => {
    const w = weeklyCommute({ mode: 'work_from_home', distanceKm: 20, daysPerWeek: 5 }, 300);
    assert.deepEqual([w.weeklyKm, w.co2Kg, w.inhaledPm25Ug], [0, 0, 0]);
  });

  it('suggests context-aware alternatives', () => {
    assert.equal(suggestAlternative('car_petrol', 1, 4), 'walk');
    assert.equal(suggestAlternative('car_petrol', 4, 1), 'bicycle');
    assert.equal(
      suggestAlternative('car_petrol', 4, 3),
      'metro',
      'avoid active travel in heavy smog',
    );
    assert.equal(suggestAlternative('two_wheeler', 15, 0), 'metro');
    assert.equal(suggestAlternative('metro', 15, 0), null);
    assert.equal(suggestAlternative('car_diesel', 0, 2), null);
  });

  it('reports positive savings when switching car → metro', () => {
    const cmp = compareCommute(
      { mode: 'car_diesel', distanceKm: 12, daysPerWeek: 5 },
      'metro',
      180,
    );
    assert.ok(cmp.co2SavedKg > 0);
    assert.ok(cmp.tailpipePm25SavedG > 0);
    assert.equal(cmp.co2SavedKgPerYear, Math.round(cmp.co2SavedKg * 52));
    assert.ok(cmp.inhaledChangeUg < 0, 'metro also lowers personal exposure');
  });

  it('rejects unknown modes', () => {
    assert.throws(
      () =>
        weeklyCommute({ mode: /** @type {any} */ ('rocket'), distanceKm: 1, daysPerWeek: 1 }, 10),
      RangeError,
    );
  });
});

describe('forecast windows', () => {
  const hourly = Array.from({ length: 24 }, (_, i) => ({
    time: `2026-11-29T${String(i).padStart(2, '0')}:00`,
    pm2_5: i === 14 || i === 15 ? 40 : i === 7 || i === 8 ? 300 : 150,
  }));

  it('finds the cleanest and worst daytime windows', () => {
    assert.deepEqual(findWindow(hourly, { mode: 'cleanest' }), {
      start: '14:00',
      end: '16:00',
      startTime: '2026-11-29T14:00',
      avgPm25: 40,
    });
    assert.equal(findWindow(hourly, { mode: 'worst' })?.start, '07:00');
  });

  it('ignores night hours', () => {
    const night = hourly.map((h, i) => ({ ...h, pm2_5: i === 2 ? 1 : h.pm2_5 }));
    assert.notEqual(findWindow(night)?.start, '02:00');
  });

  it('returns null for empty or too-short data', () => {
    assert.equal(findWindow([]), null);
    assert.equal(findWindow([{ time: '2026-11-29T10:00', pm2_5: 5 }]), null);
    assert.equal(findWindow(/** @type {any} */ (null)), null);
  });

  it('looks up PM2.5 at a given hour', () => {
    assert.equal(pm25AtHour(hourly, 7), 300);
    assert.equal(pm25AtHour([], 7), null);
  });
});
