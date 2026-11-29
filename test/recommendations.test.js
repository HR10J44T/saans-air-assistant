import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assessAir } from '../src/domain/assessment.js';
import { CATEGORY_ORDER, generateRecommendations } from '../src/domain/recommendations.js';
import { buildDailyRoutine } from '../src/domain/routine.js';
import { normalizeAirQuality } from '../src/services/airQuality.js';
import { openMeteoFixture, profile } from './helpers.js';

const scenario = (pm25, overrides) => {
  const air = normalizeAirQuality(openMeteoFixture({ pm25, amplitude: Math.min(pm25 * 0.4, 70) }));
  const p = profile(overrides);
  const assessment = assessAir(air, p.standard);
  return {
    air,
    p,
    assessment,
    recs: generateRecommendations(p, assessment, { hourly: air.hourly }),
  };
};
const ids = (recs) => recs.map((r) => r.id);

describe('recommendation engine', () => {
  it('flags the carbon-monoxide risk of coal heating as a top priority', () => {
    const { recs } = scenario(180);
    const heating = recs.find((r) => r.id === 'unsafe-heating');
    assert.equal(heating?.priority, 1);
  });

  it('sorts by priority, then category order', () => {
    const { recs } = scenario(180);
    for (let i = 1; i < recs.length; i += 1) {
      const [a, b] = [recs[i - 1], recs[i]];
      assert.ok(
        a.priority < b.priority ||
          (a.priority === b.priority &&
            CATEGORY_ORDER.indexOf(a.category) <= CATEGORY_ORDER.indexOf(b.category)),
      );
    }
  });

  it('produces unique ids and well-formed objects', () => {
    const { recs } = scenario(180);
    assert.equal(new Set(ids(recs)).size, recs.length);
    for (const r of recs) {
      assert.ok(r.title && r.action && r.why, `${r.id} has text`);
      assert.ok([1, 2, 3].includes(r.priority));
      assert.ok(CATEGORY_ORDER.includes(r.category));
      if ('impact' in r) assert.equal(typeof r.impact.summary, 'string');
    }
  });

  it('moves exercise indoors on very poor days, and shifts it on moderate days', () => {
    assert.ok(ids(scenario(180).recs).includes('exercise-indoors'));
    const moderate = scenario(45, { standard: 'us' });
    assert.ok(!ids(moderate.recs).includes('exercise-indoors'));
    assert.ok(ids(moderate.recs).includes('shift-exercise'));
  });

  it('quantifies commute savings for a diesel car', () => {
    const rec = scenario(180).recs.find((r) => r.id === 'switch-commute');
    assert.ok(rec, 'switch-commute present');
    assert.match(rec.title, /metro/i);
    const co2 = rec.impact.metrics.find((m) => m.label === 'CO₂ saved');
    assert.ok(co2.value > 0);
  });

  it('gives a short, positive plan on clean-air days', () => {
    const { recs } = scenario(5, {
      standard: 'us',
      household: {},
      commute: { mode: 'metro', distanceKm: 5, daysPerWeek: 5 },
      home: { cookingFuel: 'induction', heating: 'electric' },
    });
    assert.ok(ids(recs).includes('good-air-day'));
    assert.ok(!ids(recs).includes('wear-n95'));
    assert.ok(recs.length <= 3);
  });

  it('recommends masks earlier when the household is sensitive', () => {
    // US level 2 (Unhealthy for Sensitive Groups) around 40 µg/m³.
    const sensitive = scenario(40, { standard: 'us' });
    const notSensitive = scenario(40, { standard: 'us', household: {} });
    assert.equal(sensitive.assessment.aqi.level, 2);
    assert.ok(ids(sensitive.recs).includes('wear-n95'));
    assert.ok(!ids(notSensitive.recs).includes('wear-n95'));
  });

  it('tailors purifier advice to owners vs non-owners', () => {
    assert.ok(ids(scenario(180).recs).includes('clean-room'));
    const owner = scenario(180, { home: { hasAirPurifier: true, heating: 'electric' } });
    assert.ok(ids(owner.recs).includes('purifier-use'));
    assert.ok(!ids(owner.recs).includes('clean-room'));
  });

  it('handles biomass cooking and indoor smoking as urgent', () => {
    const { recs } = scenario(60, { home: { cookingFuel: 'biomass', smokingIndoors: true } });
    assert.equal(recs.find((r) => r.id === 'clean-cooking')?.priority, 1);
    assert.equal(recs.find((r) => r.id === 'no-indoor-smoking')?.priority, 1);
  });

  it('advises cleaner routes for open-air commuters', () => {
    assert.ok(
      ids(
        scenario(150, { commute: { mode: 'bicycle', distanceKm: 5, daysPerWeek: 5 } }).recs,
      ).includes('cleaner-route'),
    );
  });

  it('skips commute advice for people working from home', () => {
    const { recs } = scenario(180, {
      commute: { mode: 'work_from_home', distanceKm: 10, daysPerWeek: 5 },
    });
    assert.ok(!recs.some((r) => r.category === 'commute'));
  });

  it('respects the limit option', () => {
    const p = profile();
    const air = normalizeAirQuality(openMeteoFixture({ pm25: 200 }));
    assert.equal(
      generateRecommendations(p, assessAir(air, 'in'), { hourly: air.hourly, limit: 3 }).length,
      3,
    );
  });
});

describe('daily routine', () => {
  it('returns chronologically ordered, valid HH:MM items', () => {
    const { p, assessment } = scenario(180);
    const routine = buildDailyRoutine(p, assessment);
    assert.ok(routine.length >= 4);
    const times = routine.map((r) => r.time);
    assert.deepEqual(times, [...times].sort());
    for (const item of routine) {
      assert.match(item.time, /^([01]\d|2[0-3]):[0-5]\d$/);
      assert.ok(item.activity && item.reason);
    }
  });

  it('adapts to clean air, purifier owners and low-emission commuters', () => {
    const clean = scenario(5, {
      standard: 'us',
      home: { hasAirPurifier: true },
      commute: { mode: 'metro', distanceKm: 8, daysPerWeek: 5 },
    });
    const routine = buildDailyRoutine(clean.p, clean.assessment);
    assert.match(routine[0].activity, /Open windows/);
    assert.ok(routine.some((r) => /already low-emission/.test(r.reason)));
    assert.ok(routine.some((r) => /purifier to the bedroom/.test(r.activity)));
    assert.ok(
      !routine.some((r) => /Stay indoors/.test(r.activity)),
      'no smog-peak warning on clean days',
    );

    const severe = scenario(180, { home: { hasAirPurifier: true } });
    assert.match(
      buildDailyRoutine(severe.p, severe.assessment).find((r) => r.time === '06:30').activity,
      /purifier/,
    );
  });

  it('includes the commute only for commuters', () => {
    const commuter = scenario(180);
    const home = scenario(180, {
      commute: { mode: 'work_from_home', distanceKm: 0, daysPerWeek: 0 },
    });
    assert.ok(buildDailyRoutine(commuter.p, commuter.assessment).some((r) => r.time === '08:30'));
    assert.ok(!buildDailyRoutine(home.p, home.assessment).some((r) => r.time === '08:30'));
  });
});
