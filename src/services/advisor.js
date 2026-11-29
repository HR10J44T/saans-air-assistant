import { MAX_ANSWER_CHARS, clip, parseAiPlan } from '../ai/planParser.js';
import {
  CHAT_SYSTEM_INSTRUCTION,
  PLAN_RESPONSE_SCHEMA,
  PLAN_SYSTEM_INSTRUCTION,
  buildContext,
  chatUserText,
  planUserText,
} from '../ai/prompts.js';
import { assessAir } from '../domain/assessment.js';
import { generateRecommendations } from '../domain/recommendations.js';
import { buildDailyRoutine } from '../domain/routine.js';
import { silentLogger } from '../utils/logger.js';
import { fallbackAnswer, fallbackSummary } from './fallback.js';

export { parseAiPlan } from '../ai/planParser.js';
export { fallbackAnswer, fallbackSummary } from './fallback.js';

/** @typedef {import('../types.js').Profile} Profile */
/** @typedef {import('../types.js').AirData} AirData */
/** @typedef {import('../types.js').Assessment} Assessment */
/** @typedef {import('../types.js').Recommendation} Recommendation */
/** @typedef {import('../types.js').RoutineItem} RoutineItem */
/** @typedef {import('../types.js').Logger} Logger */
/** @typedef {ReturnType<typeof import('../ai/gemini.js').createGeminiClient>} GeminiClient */

/**
 * @typedef {{ air: AirData, assessment: Assessment, recommendations: Recommendation[],
 *   routine: RoutineItem[] }} Analysis
 * @typedef {{ summary: string, routine: RoutineItem[], source: 'gemini' | 'rules',
 *   model?: string, notice?: string }} Plan
 * @typedef {{ answer: string, source: 'gemini' | 'rules', model?: string }} Answer
 */

const CHAT_TEMPERATURE = 0.5;
const CHAT_MAX_OUTPUT_TOKENS = 600;
const AI_PLAN_UNAVAILABLE =
  'The AI planner is unavailable right now, so this plan was built by the rule engine.';

/**
 * A short, log-safe reason for an AI failure (an error code, never a payload).
 * @param {unknown} err
 */
const failureReason = (err) => {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return err instanceof Error ? err.message : 'unknown';
};

/**
 * Orchestrates data fetching, the deterministic engine and the optional Gemini layer.
 * Numbers always come from the deterministic engine; Gemini only rephrases them, and any
 * AI failure falls back to rule-based text so the feature never breaks.
 *
 * @param {{ airQuality: { get: (lat: number, lon: number) => Promise<AirData> },
 *   gemini: Pick<GeminiClient, 'enabled' | 'model' | 'generate'>, logger?: Logger }} deps
 */
export function createAdvisor({ airQuality, gemini, logger = silentLogger }) {
  /**
   * @param {Profile} profile
   * @returns {Promise<Analysis>}
   */
  async function analyse(profile) {
    const air = await airQuality.get(profile.location.lat, profile.location.lon);
    const assessment = assessAir(air, profile.standard);
    const recommendations = generateRecommendations(profile, assessment, { hourly: air.hourly });
    const routine = buildDailyRoutine(profile, assessment);
    return { air, assessment, recommendations, routine };
  }

  /**
   * @param {Profile} profile
   * @param {Analysis} analysis
   * @returns {Promise<Plan>}
   */
  async function aiPlan(profile, analysis) {
    /** @type {Plan} */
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
      logger.warn('AI plan unavailable, using rule-based plan', { reason: failureReason(err) });
      return { ...fallback, notice: AI_PLAN_UNAVAILABLE };
    }
  }

  return {
    /**
     * Full personalised plan for a validated profile.
     * @param {Profile} profile
     */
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

    /**
     * Answer a follow-up question grounded in the same analysis.
     * @param {Profile} profile
     * @param {string} question already validated
     * @returns {Promise<Answer>}
     */
    async answer(profile, question) {
      const analysis = await analyse(profile);
      if (gemini.enabled) {
        try {
          const text = await gemini.generate({
            systemInstruction: CHAT_SYSTEM_INSTRUCTION,
            userText: chatUserText(buildContext({ profile, ...analysis }), question),
            temperature: CHAT_TEMPERATURE,
            maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
          });
          return { answer: clip(text, MAX_ANSWER_CHARS), source: 'gemini', model: gemini.model };
        } catch (err) {
          logger.warn('AI chat unavailable, using rule-based answer', {
            reason: failureReason(err),
          });
        }
      }
      return { answer: fallbackAnswer(profile, question, analysis), source: 'rules' };
    },
  };
}
