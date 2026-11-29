import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  validateChatMessage,
  validateCoordinates,
  validatePlaceQuery,
  validateProfile,
  validateStandard,
} from '../src/domain/validation.js';
import { AppError } from '../src/utils/errors.js';
import { rawProfile } from './helpers.js';

/** Assert a validator throws a 400 mentioning `field`. */
function assertInvalid(fn, field) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof AppError);
    assert.equal(err.status, 400);
    if (field) {
      assert.ok(
        err.details.some((d) => d.field === field),
        `expected error for ${field}: ${JSON.stringify(err.details)}`,
      );
    }
    return true;
  });
}

describe('validateProfile', () => {
  it('accepts a full profile unchanged', () => {
    const p = validateProfile(rawProfile());
    assert.equal(p.commute.mode, 'car_diesel');
    assert.equal(p.household.children, true);
    assert.equal(p.home.roomAreaM2, 12);
  });

  it('fills safe defaults for optional sections', () => {
    const p = validateProfile({ location: { lat: 28.6, lon: 77.2 } });
    assert.equal(p.location.name, 'Selected location');
    assert.equal(p.standard, 'us');
    assert.equal(p.commute.mode, 'work_from_home');
    assert.equal(p.home.cookingFuel, 'lpg');
    assert.equal(p.exerciseTime, 'none');
    assert.equal(Object.values(p.household).some(Boolean), false);
  });

  it('strips unknown fields (whitelist)', () => {
    const p = validateProfile({ ...rawProfile(), isAdmin: true, __proto__: { polluted: true } });
    assert.equal('isAdmin' in p, false);
    assert.equal(/** @type {any} */ (p).polluted, undefined);
  });

  it('rejects non-objects', () => {
    assertInvalid(() => validateProfile(null), 'profile');
    assertInvalid(() => validateProfile([]), 'profile');
    assertInvalid(() => validateProfile('x'), 'profile');
  });

  it('rejects out-of-range coordinates and numbers', () => {
    assertInvalid(
      () => validateProfile(rawProfile({ location: { lat: 91, lon: 0 } })),
      'location.lat',
    );
    assertInvalid(
      () => validateProfile(rawProfile({ commute: { mode: 'bus', distanceKm: -1 } })),
      'commute.distanceKm',
    );
    assertInvalid(
      () => validateProfile(rawProfile({ commute: { mode: 'bus', daysPerWeek: 2.5 } })),
      'commute.daysPerWeek',
    );
    assertInvalid(
      () => validateProfile(rawProfile({ home: { roomAreaM2: 1 } })),
      'home.roomAreaM2',
    );
  });

  it('rejects unknown enum values and wrong types', () => {
    assertInvalid(
      () => validateProfile(rawProfile({ commute: { mode: 'rocket' } })),
      'commute.mode',
    );
    assertInvalid(() => validateProfile(rawProfile({ standard: 'eu' })), 'standard');
    assertInvalid(
      () => validateProfile(rawProfile({ household: { children: 'yes' } })),
      'household.children',
    );
    assertInvalid(
      () => validateProfile(rawProfile({ location: { lat: 'abc', lon: 1 } })),
      'location.lat',
    );
  });

  it('reports every problem at once', () => {
    try {
      validateProfile(
        rawProfile({ standard: 'x', exerciseTime: 'noon', location: { lat: 200, lon: 500 } }),
      );
      assert.fail('should throw');
    } catch (err) {
      assert.ok(err.details.length >= 4);
    }
  });

  it('cleans control characters and limits text length', () => {
    const p = validateProfile(
      rawProfile({ location: { name: 'Delhi\u0000\u0007', lat: 28.6, lon: 77.2 } }),
    );
    assert.equal(p.location.name, 'Delhi');
    assertInvalid(
      () => validateProfile(rawProfile({ location: { name: 'x'.repeat(101), lat: 1, lon: 1 } })),
      'location.name',
    );
  });
});

describe('other validators', () => {
  it('validates coordinates from query strings', () => {
    assert.deepEqual(validateCoordinates('28.5', '77.1'), { lat: 28.5, lon: 77.1 });
    assertInvalid(() => validateCoordinates(undefined, '77'), 'lat');
    assertInvalid(() => validateCoordinates('10', '181'), 'lon');
  });

  it('validates the AQI standard', () => {
    assert.equal(validateStandard(undefined), 'us');
    assert.equal(validateStandard('in'), 'in');
    assertInvalid(() => validateStandard('cn'), 'standard');
  });

  it('validates place queries', () => {
    assert.equal(validatePlaceQuery('  São Paulo '), 'São Paulo');
    assert.equal(validatePlaceQuery('गुरुग्राम'), 'गुरुग्राम');
    assertInvalid(() => validatePlaceQuery('a'), 'q');
    assertInvalid(() => validatePlaceQuery('<script>'), 'q');
    assertInvalid(() => validatePlaceQuery(undefined), 'q');
  });

  it('validates chat messages', () => {
    assert.equal(validateChatMessage('  hello  '), 'hello');
    assertInvalid(() => validateChatMessage('   '), 'message');
    assertInvalid(() => validateChatMessage('x'.repeat(501)), 'message');
    assertInvalid(() => validateChatMessage(42), 'message');
  });
});
