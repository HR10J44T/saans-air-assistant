import { el } from './dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WHO_GUIDELINE = 15;

/**
 * @param {string} tag
 * @param {Record<string, string | number>} attrs
 * @param {string} [text]
 */
function svg(tag, attrs, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Whether an hourly timestamp falls inside a 2-hour forecast window.
 * @param {string} time local "YYYY-MM-DDTHH:MM"
 * @param {{ startTime: string } | null} win
 */
export const inWindow = (time, win) => {
  if (!win) return false;
  return time >= win.startTime && time < addHours(win.startTime, 2);
};

/**
 * Add hours to a local "YYYY-MM-DDTHH:MM" string without timezone conversion.
 * @param {string} isoLocal
 * @param {number} hours
 */
export function addHours(isoLocal, hours) {
  const d = new Date(`${isoLocal}:00Z`);
  d.setUTCHours(d.getUTCHours() + hours);
  return d.toISOString().slice(0, 16);
}

/**
 * Accessible bar chart of the next 24 hours of PM2.5. The SVG has a text description,
 * and the same data is also rendered as a table elsewhere on the page.
 * @param {HTMLElement} container
 * @param {{ time: string, pm2_5: number }[]} hourly
 * @param {{ startTime: string, start: string, end: string, avgPm25: number } | null} best
 * @param {{ startTime: string, start: string, end: string, avgPm25: number } | null} worst
 */
export function renderForecastChart(container, hourly, best, worst) {
  const data = hourly.slice(0, 24);
  if (data.length === 0) {
    container.replaceChildren(
      el('p', { className: 'muted', text: 'No forecast is available for this location.' }),
    );
    return;
  }

  const width = 720;
  const height = 220;
  const pad = { top: 16, right: 12, bottom: 28, left: 40 };
  const max = Math.max(WHO_GUIDELINE * 1.5, ...data.map((d) => d.pm2_5)) * 1.1;
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const barW = innerW / data.length;
  /** @param {number} v concentration → SVG y coordinate */
  const y = (v) => pad.top + innerH - (v / max) * innerH;

  const min = data.reduce((a, b) => (b.pm2_5 < a.pm2_5 ? b : a));
  const peak = data.reduce((a, b) => (b.pm2_5 > a.pm2_5 ? b : a));
  const description =
    `PM2.5 ranges from ${min.pm2_5} µg/m³ at ${min.time.slice(11)} to ${peak.pm2_5} µg/m³ at ${peak.time.slice(11)}.` +
    (best ? ` Cleanest daytime window ${best.start} to ${best.end}.` : '') +
    ` The dashed line marks the WHO 24-hour guideline of ${WHO_GUIDELINE} µg/m³.`;

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-labelledby': 'chart-title chart-desc',
  });
  root.append(
    svg('title', { id: 'chart-title' }, 'Hourly PM2.5 forecast'),
    svg('desc', { id: 'chart-desc' }, description),
  );

  for (const tick of [0, Math.round(max / 2), Math.round(max)]) {
    root.append(
      svg(
        'text',
        { x: pad.left - 6, y: y(tick) + 4, 'text-anchor': 'end', class: 'axis' },
        String(tick),
      ),
    );
  }

  data.forEach((d, i) => {
    const cls = inWindow(d.time, best) ? 'bar best' : inWindow(d.time, worst) ? 'bar worst' : 'bar';
    const barH = Math.max(1, pad.top + innerH - y(d.pm2_5));
    const rect = svg('rect', {
      x: pad.left + i * barW + 1,
      y: y(d.pm2_5),
      width: Math.max(1, barW - 2),
      height: barH,
      rx: 2,
      class: cls,
    });
    rect.append(svg('title', {}, `${d.time.slice(11)} — ${d.pm2_5} µg/m³`));
    root.append(rect);
    if (i % 3 === 0) {
      root.append(
        svg(
          'text',
          {
            x: pad.left + i * barW + barW / 2,
            y: height - 8,
            'text-anchor': 'middle',
            class: 'axis',
          },
          d.time.slice(11, 13),
        ),
      );
    }
  });

  const gy = y(WHO_GUIDELINE);
  root.append(
    svg('line', { x1: pad.left, x2: width - pad.right, y1: gy, y2: gy, class: 'guide' }),
    svg(
      'text',
      { x: width - pad.right, y: gy - 5, 'text-anchor': 'end', class: 'guide-label' },
      'WHO guideline',
    ),
  );

  const legend = el('ul', { className: 'legend', 'aria-hidden': 'true' }, [
    el('li', {}, [el('span', { className: 'swatch' }), 'Forecast']),
    best && el('li', {}, [el('span', { className: 'swatch swatch-best' }), 'Cleanest window']),
    worst && el('li', {}, [el('span', { className: 'swatch swatch-worst' }), 'Smog peak']),
  ]);
  container.replaceChildren(root, legend);
}
