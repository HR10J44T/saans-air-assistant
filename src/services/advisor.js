import { assessAir } from '../domain/assessment.js';
import { generateRecommendations } from '../domain/recommendations.js';
import { buildDailyRoutine } from '../domain/routine.js';
import {
  CHAT_SYSTEM_INSTRUCTION,
  PLAN_RESPONSE_SCHEMA,
  PLAN_SYSTEM_INSTRUCTION,
  buildContext,
  chatUserText,
  planUserText,
} from '../ai/prompts.js';
import { silentLogger } from '../utils/logger.js';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_SUMMARY = 900;
const MAX_FIELD = 300;
const MAX_ANSWER = 1500;

/** Normalise loose model output such as "7:00" to "07:00". */
const normaliseTime = (t) =>
  typeof t === 'string' && /^\d:\d\d$/.test(t.trim())
    ? `0${t.trim()}`
    : typeof t === 'string'
      ? t.trim()
      : '';
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * Parse and strictly validate the model's JSON plan. Throws on anything unexpected.
 * @param {string} text
 * @returns {{ summary: string, routine: { time: string, activity: string, reason: string }[] }}
 */
export function parseAiPlan(text) {
  const json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  if (typeof json?.summary !== 'string' || json.summary.trim().length === 0) {
    throw new Error('summary missing');
  }
  if (!Array.isArray(json.routine) || json.routine.length === 0) throw new Error('routine missing');

  const routine = json.routine.slice(0, 8).map((item) => {
    const time = normaliseTime(item?.time);
    if (!TIME_PATTERN.test(time)) throw new Error('invalid routine time');
    if (
      typeof item.activity !== 'string' ||
      typeof item.reason !== 'string' ||
      !item.activity.trim()
    ) {
      throw new Error('invalid routine item');
    }
    return {
      time,
      activity: clip(item.activity.trim(), MAX_FIELD),
      reason: clip(item.reason.trim(), MAX_FIELD),
    };
  });
  routine.sort((a, b) => a.time.localeCompare(b.time));
  return { summary: clip(json.summary.trim(), MAX_SUMMARY), routine };
}

/** Rule-based summary used when the AI is unavailable. */
export function fallbackSummary(profile, { assessment, recommendations }) {
  const { aqi, pm25, whoMultiple, cigarettesPerDay } = assessment;
  const parts = [
    `In ${profile.location.name}, PM2.5 is ${pm25} µg/m³ — AQI ${aqi.value} (${aqi.category}), about ${whoMultiple}× the WHO 24-hour guideline${cigarettesPerDay >= 1 ? ` and roughly like smoking ${cigarettesPerDay} cigarettes a day` : ''}.`,
  ];
  const top = recommendations[0];
  if (top) parts.push(`Top priority: ${top.title}.${top.impact ? ` ${top.impact.summary}` : ''}`);
  return parts.join(' ');
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'should',
  'what',
  'how',
  'can',
  'are',
  'today',
  'with',
  'this',
  'that',
  'does',
  'our',
  'your',
  'you',
  'have',
  'there',
  'about',
  'any',
  'tips',
  'best',
]);
const SYNONYMS = Object.freeze({
  mask: ['n95', 'respirator', 'mask'],
  kid: ['children', 'vulnerable'],
  kids: ['children', 'vulnerable'],
  child: ['children', 'vulnerable'],
  run: ['exercise', 'workout', 'outdoor'],
  running: ['exercise', 'workout', 'outdoor'],
  walk: ['exercise', 'outdoor', 'walks'],
  jog: ['exercise', 'workout', 'outdoor'],
  car: ['car', 'drive', 'commute'],
  drive: ['car', 'drive', 'commute'],
  office: ['commute', 'work'],
  window: ['windows', 'ventilate'],
  windows: ['windows', 'ventilate'],
  purifier: ['purifier', 'hepa', 'filter'],
  heater: ['heater', 'heating', 'coal'],
  cooking: ['cooking', 'cook', 'exhaust'],
  plants: ['plants', 'houseplants'],
});

/** @param {string} question */
function keywords(question) {
  const words = question.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  return [
    ...new Set(
      words
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
        .flatMap((w) => [w, ...(SYNONYMS[w] ?? [])]),
    ),
  ];
}

/** Keyword-matched answer from the deterministic recommendations (offline mode). */
export function fallbackAnswer(profile, question, { assessment, recommendations }) {
  const terms = keywords(question);
  const scored = recommendations
    .map((rec) => {
      const haystack = `${rec.title} ${rec.action} ${rec.why}`.toLowerCase();
      return { rec, score: terms.reduce((s, t) => s + (haystack.includes(t) ? 1 : 0), 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.rec.priority - b.rec.priority)
    .slice(0, 2)
    .map((x) => x.rec);
  const picks = scored.length > 0 ? scored : recommendations.slice(0, 2);

  const { aqi, pm25 } = assessment;
  const lines = [
    `Right now in ${profile.location.name} the AQI is ${aqi.value} (${aqi.category}) with PM2.5 at ${pm25} µg/m³.`,
  ];
  for (const rec of picks) {
    lines.push(`- ${rec.title}: ${rec.action}${rec.impact ? ` ${rec.impact.summary}` : ''}`);
  }
  return lines.join('\n');
}

/**
 * Orchestrates data fetching, the deterministic engine and the optional Gemini layer.
 * @param {{ airQuality: { get: (lat: number, lon: number) => Promise<any> },
 *   gemini: { enabled: boolean, model: string, generate: Function }, logger?: any }} deps
 */
export function createAdvisor({ airQuality, gemini, logger = silentLogger }) {
  async function analyse(profile) {
    const air = await airQuality.get(profile.location.lat, profile.location.lon);
    const assessment = assessAir(air, profile.standard);
    const recommendations = generateRecommendations(profile, assessment, { hourly: air.hourly });
    const routine = buildDailyRoutine(profile, assessment);
    return { air, assessment, recommendations, routine };
  }

  async function aiPlan(profile, analysis) {
    const fallback = {
      summary: fallbackSummary(profile, analysis),
      routine: analysis.routine,
      source: 'rules',
    };
    if (!gemini.enabled) return fallback;
    try {
      const text = await gemini.generate({
        systemInstruction: PLAN_SYSTEM_INSTRUCTION,
        userText: planUserText(buildContext({ profile, ...analysis })),
        responseSchema: PLAN_RESPONSE_SCHEMA,
      });
      return { ...parseAiPlan(text), source: 'gemini', model: gemini.model };
    } catch (err) {
      logger.warn('AI plan unavailable, using rule-based plan', {
        reason: err?.code ?? err?.message,
      });
      return {
        ...fallback,
        notice:
          'The AI planner is unavailable right now, so this plan was built by the rule engine.',
      };
    }
  }

  return {
    /** Full personalised plan for a validated profile. */
    async buildPlan(profile) {
      const analysis = await analyse(profile);
      const plan = await aiPlan(profile, analysis);
      return {
        location: profile.location,
        air: analysis.air,
        assessment: analysis.assessment,
        recommendations: analysis.recommendations,
        plan,
        generatedAt: new Date().toISOString(),
      };
    },

    /** Answer a follow-up question grounded in the same analysis. */
    async answer(profile, question) {
      const analysis = await analyse(profile);
      if (gemini.enabled) {
        try {
          const text = await gemini.generate({
            systemInstruction: CHAT_SYSTEM_INSTRUCTION,
            userText: chatUserText(buildContext({ profile, ...analysis }), question),
            temperature: 0.5,
            maxOutputTokens: 600,
          });
          return { answer: clip(text, MAX_ANSWER), source: 'gemini', model: gemini.model };
        } catch (err) {
          logger.warn('AI chat unavailable, using rule-based answer', {
            reason: err?.code ?? err?.message,
          });
        }
      }
      return { answer: fallbackAnswer(profile, question, analysis), source: 'rules' };
    },
  };
}
