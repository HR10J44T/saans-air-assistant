import { AppError } from '../utils/errors.js';
import { fetchJson } from '../services/http.js';

export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * @param {unknown} part
 * @returns {part is { text: string }}
 */
const isTextPart = (part) =>
  part !== null &&
  typeof part === 'object' &&
  typeof (/** @type {{ text?: unknown }} */ (part).text) === 'string';

/**
 * Thin client for the Google Gemini `generateContent` REST API.
 * The API key is sent in the `x-goog-api-key` header (never in the URL, so it cannot leak
 * into proxy or access logs) and is never exposed to the browser.
 *
 * @param {{ apiKey?: string, model: string, fetchImpl?: typeof fetch, timeoutMs?: number, baseUrl?: string }} options
 */
export function createGeminiClient({
  apiKey = '',
  model,
  fetchImpl = globalThis.fetch,
  timeoutMs = 20_000,
  baseUrl = GEMINI_BASE_URL,
}) {
  const enabled = apiKey.length > 0;

  /**
   * @param {{ systemInstruction: string, userText: string, responseSchema?: object,
   *   temperature?: number, maxOutputTokens?: number }} request
   * @returns {Promise<string>} the model's text output
   */
  async function generate({
    systemInstruction,
    userText,
    responseSchema,
    temperature = 0.4,
    maxOutputTokens = 1200,
  }) {
    if (!enabled) {
      throw new AppError(503, 'AI_DISABLED', 'The AI assistant is not configured on this server.');
    }

    // Gemini 2.5 Flash models "think" by default, which adds latency and consumes the
    // output budget. Our prompts are fully grounded, so thinking is disabled for them.
    const disableThinking = /^gemini-2\.5-flash/.test(model);
    const generationConfig = {
      temperature,
      maxOutputTokens,
      ...(responseSchema ? { responseMimeType: 'application/json', responseSchema } : {}),
      ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    };

    const data = await fetchJson(
      fetchImpl,
      `${baseUrl}/${encodeURIComponent(model)}:generateContent`,
      {
        timeoutMs,
        label: 'AI',
        init: {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts: [{ text: userText }] }],
            generationConfig,
          }),
        },
      },
    );

    const candidate = data?.candidates?.[0];
    /** @type {unknown[]} */
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const text = parts
      .map((part) => (isTextPart(part) ? part.text : ''))
      .join('')
      .trim();
    if (!text) {
      throw new AppError(502, 'AI_EMPTY', 'The AI returned no answer.', {
        finishReason: candidate?.finishReason ?? data?.promptFeedback?.blockReason,
      });
    }
    return text;
  }

  return { enabled, model, generate };
}
