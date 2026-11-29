/**
 * Shared JSDoc type definitions. This module has no runtime code; it is imported only
 * for types (e.g. `@typedef {import('../types.js').Profile} Profile`) so the whole
 * codebase is type-checked by TypeScript in strict mode (`checkJs`).
 */

/** @typedef {'us' | 'in'} AqiStandard */
/** @typedef {'pm2_5' | 'pm10'} IndexedPollutant */

/**
 * @typedef {'car_petrol' | 'car_diesel' | 'car_ev' | 'two_wheeler' | 'auto_cng' | 'bus'
 *   | 'metro' | 'bicycle' | 'walk' | 'work_from_home'} CommuteModeId
 */
/** @typedef {'lpg' | 'png' | 'induction' | 'biomass' | 'kerosene' | 'coal'} CookingFuel */
/** @typedef {'none' | 'electric' | 'heat_pump' | 'gas' | 'wood' | 'coal' | 'kerosene'} Heating */
/** @typedef {'none' | 'morning' | 'evening'} ExerciseTime */
/** @typedef {'children' | 'elderly' | 'respiratory' | 'heart' | 'pregnant'} HouseholdMember */

/**
 * Validated household profile (output of `validateProfile`).
 * @typedef {{
 *   location: { name: string, lat: number, lon: number },
 *   standard: AqiStandard,
 *   household: Record<HouseholdMember, boolean>,
 *   commute: { mode: CommuteModeId, distanceKm: number, daysPerWeek: number },
 *   home: { cookingFuel: CookingFuel, heating: Heating, hasAirPurifier: boolean,
 *     smokingIndoors: boolean, roomAreaM2: number },
 *   exerciseTime: ExerciseTime,
 * }} Profile
 */

/** @typedef {{ time: string, pm2_5: number, pm10?: number | null }} HourlyPoint */

/**
 * @typedef {{ time: string, pm2_5: number, pm10: number | null, no2: number | null,
 *   o3: number | null, co: number | null, so2: number | null }} CurrentAir
 */

/** @typedef {{ timezone: string, current: CurrentAir, hourly: HourlyPoint[], source: string }} AirData */

/**
 * @typedef {{ standard: AqiStandard, standardName: string, value: number, level: number,
 *   category: string, dominantPollutant: string,
 *   subIndices: Partial<Record<IndexedPollutant, number>> }} AqiResult
 */

/** @typedef {{ start: string, end: string, startTime: string, avgPm25: number }} TimeWindow */

/**
 * @typedef {{ aqi: AqiResult, pm25: number, whoMultiple: number, cigarettesPerDay: number,
 *   bestWindow: TimeWindow | null, worstWindow: TimeWindow | null }} Assessment
 */

/** @typedef {{ label: string, value: number | string, unit?: string }} Metric */

/**
 * @typedef {{ id: string, category: 'health' | 'activity' | 'commute' | 'indoor' | 'community',
 *   priority: 1 | 2 | 3, title: string, action: string, why: string,
 *   impact?: { summary: string, metrics?: Metric[] } }} Recommendation
 */

/** @typedef {{ time: string, activity: string, reason: string }} RoutineItem */

/**
 * @typedef {{ debug: (message: string, fields?: Record<string, unknown>) => void,
 *   info: (message: string, fields?: Record<string, unknown>) => void,
 *   warn: (message: string, fields?: Record<string, unknown>) => void,
 *   error: (message: string, fields?: Record<string, unknown>) => void }} Logger
 */

export {};
