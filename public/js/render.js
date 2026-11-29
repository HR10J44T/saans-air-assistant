import { renderForecastChart } from './chart.js';
import { byId, el } from './dom.js';

/** @typedef {import('../lib/types.js').AirData} AirData */
/** @typedef {import('../lib/types.js').Assessment} Assessment */
/** @typedef {import('../lib/types.js').Recommendation} Recommendation */
/** @typedef {import('../lib/types.js').CurrentAir} CurrentAir */
/** @typedef {import('../lib/services/advisor.js').Plan} Plan */
/**
 * Response of the plan endpoint (server or in-browser).
 * @typedef {{ location: { name: string }, air: AirData, assessment: Assessment,
 *   recommendations: Recommendation[], plan: Plan }} PlanResult
 */
/** @typedef {Recommendation['category']} Category */
/** @typedef {'user' | 'bot' | 'error'} ChatRole */

/** @type {Readonly<Record<Category, string>>} */
const CATEGORY_LABELS = Object.freeze({
  health: 'Health',
  indoor: 'Indoor air',
  activity: 'Activity',
  commute: 'Commute',
  community: 'Community',
});
/** @type {Readonly<Record<Recommendation['priority'], string>>} */
const PRIORITY_LABELS = Object.freeze({ 1: 'Do today', 2: 'High impact', 3: 'Good habit' });
/** @type {readonly [Exclude<keyof CurrentAir, 'time'>, string, string][]} */
const POLLUTANTS = Object.freeze([
  ['pm2_5', 'PM2.5 (fine particles)', 'µg/m³'],
  ['pm10', 'PM10 (coarse particles)', 'µg/m³'],
  ['no2', 'Nitrogen dioxide (NO₂)', 'µg/m³'],
  ['o3', 'Ozone (O₃)', 'µg/m³'],
  ['so2', 'Sulphur dioxide (SO₂)', 'µg/m³'],
  ['co', 'Carbon monoxide (CO)', 'µg/m³'],
]);

/** @param {PlanResult} result */
function renderAqi({ assessment, air }) {
  const { aqi } = assessment;
  byId('aqi-card').dataset.level = String(aqi.level);
  byId('aqi-value').textContent = String(aqi.value);
  byId('aqi-category').textContent = aqi.category;
  byId('aqi-standard').textContent =
    `${aqi.standardName} · dominant pollutant ${aqi.dominantPollutant} · as of ${air.current.time.replace('T', ' ')} (${air.timezone})`;
  const facts = [
    `PM2.5 ${air.current.pm2_5} µg/m³ — ${assessment.whoMultiple}× the WHO 24-hour guideline`,
    assessment.cigarettesPerDay >= 0.5
      ? `Breathing this all day ≈ ${assessment.cigarettesPerDay} cigarettes`
      : 'Well below cigarette-equivalent levels',
  ];
  byId('aqi-facts').replaceChildren(...facts.map((f) => el('li', { text: f })));
}

/** @param {Plan} plan */
function renderPlan(plan) {
  byId('plan-summary').textContent = plan.summary;
  byId('plan-source').textContent =
    plan.source === 'gemini' ? 'Written by Gemini AI' : 'Rule-based';
  const notice = byId('plan-notice');
  notice.hidden = !plan.notice;
  notice.textContent = plan.notice ?? '';
  byId('routine-list').replaceChildren(
    ...plan.routine.map((item) =>
      el('li', {}, [
        el('time', { text: item.time }),
        el('div', {}, [
          el('p', { className: 'activity', text: item.activity }),
          el('p', { className: 'reason', text: item.reason }),
        ]),
      ]),
    ),
  );
}

/** @param {PlanResult} result */
function renderForecast({ air, assessment }) {
  const { bestWindow: best, worstWindow: worst } = assessment;
  /** @type {string[]} */
  const parts = [];
  if (best) {
    parts.push(`Cleanest daytime window: ${best.start}–${best.end} (≈${best.avgPm25} µg/m³).`);
  }
  if (worst) parts.push(`Smog peak: ${worst.start}–${worst.end} (≈${worst.avgPm25} µg/m³).`);
  byId('window-text').textContent = parts.join(' ') || 'Forecast windows are unavailable.';
  renderForecastChart(byId('forecast-chart'), air.hourly, best, worst);
  byId('forecast-table').replaceChildren(
    ...air.hourly
      .slice(0, 24)
      .map((h) =>
        el('tr', {}, [
          el('td', { text: h.time.replace('T', ' ') }),
          el('td', { text: String(h.pm2_5) }),
        ]),
      ),
  );
}

/** @param {AirData} air */
function renderPollutants(air) {
  byId('pollutant-table').replaceChildren(
    ...POLLUTANTS.filter(
      ([key]) => air.current[key] !== null && air.current[key] !== undefined,
    ).map(([key, label, unit]) =>
      el('tr', {}, [
        el('th', { scope: 'row', text: label }),
        el('td', { text: `${air.current[key]} ${unit}` }),
      ]),
    ),
  );
  byId('data-source').textContent =
    `Source: ${air.source}. Values are model estimates for a ~10 km area, not a street-level monitor.`;
}

/** @param {Recommendation} rec */
function recCard(rec) {
  return el(
    'li',
    { className: 'rec', 'data-priority': rec.priority, 'data-category': rec.category },
    [
      el('p', { className: 'meta' }, [
        el('span', { text: PRIORITY_LABELS[rec.priority] }),
        el('span', { 'aria-hidden': 'true', text: '·' }),
        el('span', { text: CATEGORY_LABELS[rec.category] }),
      ]),
      el('h4', { text: rec.title }),
      el('p', { text: rec.action }),
      el('p', { className: 'why' }, [el('strong', { text: 'Why: ' }), rec.why]),
      rec.impact &&
        el('div', { className: 'impact' }, [
          el('p', {}, [el('strong', { text: 'Impact: ' }), rec.impact.summary]),
          rec.impact.metrics?.length
            ? el(
                'ul',
                { className: 'metrics', 'aria-label': 'Impact figures' },
                rec.impact.metrics.map((m) =>
                  el('li', { text: `${m.label}: ${m.value}${m.unit ? ` ${m.unit}` : ''}` }),
                ),
              )
            : null,
        ]),
    ],
  );
}

/** @param {Recommendation[]} recs */
function renderRecommendations(recs) {
  const list = byId('rec-list');
  const filters = byId('rec-filters');
  const categories = [...new Set(recs.map((r) => r.category))];

  /** @param {Category | 'all'} category */
  const apply = (category) => {
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.category === category));
    }
    list.replaceChildren(
      ...recs.filter((r) => category === 'all' || r.category === category).map(recCard),
    );
  };

  filters.replaceChildren(
    .../** @type {(Category | 'all')[]} */ (['all', ...categories]).map((category) => {
      const count =
        category === 'all' ? recs.length : recs.filter((r) => r.category === category).length;
      const button = el('button', {
        type: 'button',
        className: 'chip',
        'data-category': category,
        'aria-pressed': 'false',
        text: `${category === 'all' ? 'All' : CATEGORY_LABELS[category]} (${count})`,
      });
      button.addEventListener('click', () => apply(category));
      return button;
    }),
  );
  apply('all');
}

/**
 * Render a full plan response into the results section.
 * @param {PlanResult} result
 */
export function renderResults(result) {
  byId('results-place').textContent = result.location.name;
  renderAqi(result);
  renderPlan(result.plan);
  renderForecast(result);
  renderRecommendations(result.recommendations);
  renderPollutants(result.air);
}

/**
 * Append a chat message bubble.
 * @param {ChatRole} role
 * @param {string} text
 */
export function appendChat(role, text) {
  const who = role === 'user' ? 'You' : role === 'error' ? 'Error' : 'Saans';
  byId('chat-log').append(
    el('p', { className: `msg ${role === 'user' ? 'user' : role === 'error' ? 'error' : 'bot'}` }, [
      el('span', { className: 'who', text: who }),
      text,
    ]),
  );
}
