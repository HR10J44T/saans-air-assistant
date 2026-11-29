import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { categorize, computeAqi, subIndex } from '../src/domain/aqi.js';

describe('US EPA AQI', () => {
  it('maps PM2.5 breakpoints exactly', () => {
    assert.equal(subIndex(0, 'pm2_5', 'us'), 0);
    assert.equal(subIndex(9.0, 'pm2_5', 'us'), 50);
    assert.equal(subIndex(9.1, 'pm2_5', 'us'), 51);
    assert.equal(subIndex(35.4, 'pm2_5', 'us'), 100);
    assert.equal(subIndex(55.5, 'pm2_5', 'us'), 151);
    assert.equal(subIndex(225.5, 'pm2_5', 'us'), 301);
  });

  it('truncates concentrations before lookup (no gaps between bands)', () => {
    assert.equal(subIndex(9.05, 'pm2_5', 'us'), 50);
    assert.equal(subIndex(54.9, 'pm10', 'us'), 50);
  });

  it('caps values above the top breakpoint at 500', () => {
    assert.equal(subIndex(900, 'pm2_5', 'us'), 500);
    assert.equal(subIndex(1000, 'pm10', 'us'), 500);
  });

  it('categorises index values', () => {
    assert.deepEqual(categorize(50, 'us'), { level: 0, category: 'Good' });
    assert.deepEqual(categorize(101, 'us'), {
      level: 2,
      category: 'Unhealthy for Sensitive Groups',
    });
    assert.deepEqual(categorize(400, 'us'), { level: 5, category: 'Hazardous' });
  });
});

describe('India National AQI', () => {
  it('maps PM2.5 band edges', () => {
    assert.equal(subIndex(30, 'pm2_5', 'in'), 50);
    assert.equal(subIndex(60, 'pm2_5', 'in'), 100);
    assert.equal(subIndex(90, 'pm2_5', 'in'), 200);
    assert.equal(subIndex(250, 'pm2_5', 'in'), 400);
  });

  it('maps PM10 band edges', () => {
    assert.equal(subIndex(100, 'pm10', 'in'), 100);
    assert.equal(subIndex(350, 'pm10', 'in'), 300);
  });

  it('uses Indian category names', () => {
    assert.equal(categorize(250, 'in').category, 'Poor');
    assert.equal(categorize(450, 'in').category, 'Severe');
  });
});

describe('computeAqi', () => {
  it('reports the maximum sub-index and dominant pollutant', () => {
    const result = computeAqi({ pm2_5: 20, pm10: 300 }, 'us');
    assert.equal(result.dominantPollutant, 'PM10');
    assert.equal(result.value, result.subIndices.pm10);
    assert.ok(result.value > result.subIndices.pm2_5);
  });

  it('works with PM2.5 alone and ignores missing PM10', () => {
    const result = computeAqi({ pm2_5: 180, pm10: null }, 'in');
    assert.equal(result.dominantPollutant, 'PM2.5');
    assert.equal(result.category, 'Very Poor');
  });

  it('rejects invalid input', () => {
    assert.throws(() => computeAqi({}, 'us'), RangeError);
    assert.throws(() => subIndex(-1, 'pm2_5'), RangeError);
    assert.throws(() => subIndex(10, 'pm2_5', /** @type {any} */ ('eu')), RangeError);
    assert.throws(() => subIndex(10, /** @type {any} */ ('o3')), RangeError);
  });
});
