// Hand-rolled SVG/HTML charts for the dashboard. Thin marks, recessive axes,
// one hue for magnitude, and a hover tooltip on every mark.

import { el, formatDuration } from './util.js';

const NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
}

// ------------------------------------------------------------------ tooltip

const tipEl = () => document.getElementById('tooltip');

/** rows: [{ value, label }] — value leads (strong), label follows. */
export function showTip(evt, rows) {
  const t = tipEl();
  t.replaceChildren(...rows.map((r) => el('div', { class: 'tip-row' },
    r.value !== undefined ? el('strong', { text: r.value }) : null,
    r.label ? el('span', { text: r.label }) : null)));
  t.hidden = false;
  const pad = 14;
  const { innerWidth: W, innerHeight: H } = window;
  const rect = t.getBoundingClientRect();
  let x = evt.clientX + pad;
  let y = evt.clientY + pad;
  if (x + rect.width > W - 8) x = evt.clientX - rect.width - pad;
  if (y + rect.height > H - 8) y = evt.clientY - rect.height - pad;
  t.style.left = `${Math.max(8, x)}px`;
  t.style.top = `${Math.max(8, y)}px`;
}

export function hideTip() {
  tipEl().hidden = true;
}

// ------------------------------------------------------------------ helpers

const MIN = 60000;
const STEPS = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720].map((m) => m * MIN);

/** Clean duration ticks: 0, 30m, 1h, 1h 30m … at most ~4 intervals. */
export function durationTicks(maxMs) {
  const step = STEPS.find((s) => maxMs / s <= 4) || STEPS[STEPS.length - 1];
  const max = Math.max(step, Math.ceil(maxMs / step) * step);
  const ticks = [];
  for (let v = 0; v <= max + 1; v += step) ticks.push(v);
  return { ticks, max };
}

/** Column path with a 4px rounded data end and a square baseline. */
function columnPath(x, y, w, h, r = 4) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

// ------------------------------------------------------------------ column chart

/**
 * @param container  element to render into (cleared)
 * @param opts.data  [{ key, value, label?, tip: [{value,label}] }]
 * @param opts.xLabels  [{ index, text }]  which columns get an axis label
 * @param opts.goal  optional reference value drawn as a solid hairline
 * @param opts.ariaLabel  accessible name
 */
export function columnChart(container, { data, xLabels = [], goal = 0, height = 220, ariaLabel = '' }) {
  container.replaceChildren();
  const width = Math.max(260, Math.floor(container.clientWidth));
  const m = { top: 22, right: 14, bottom: 26, left: 50 };
  const pw = width - m.left - m.right;
  const ph = height - m.top - m.bottom;
  const peak = Math.max(0, ...data.map((d) => d.value));
  const { ticks, max } = durationTicks(Math.max(peak, goal, 15 * MIN));
  const y = (v) => m.top + ph - (v / max) * ph;
  const band = pw / Math.max(1, data.length);
  const bw = Math.max(1, Math.min(24, band * 0.7, band - 2));

  const svg = svgEl('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': ariaLabel, class: 'chart' });

  for (const t of ticks) {
    svg.append(svgEl('line', { x1: m.left, x2: width - m.right, y1: y(t), y2: y(t), class: t === 0 ? 'axis-line' : 'grid-line' }));
    svg.append(svgEl('text', { x: m.left - 8, y: y(t) + 4, class: 'axis-text', 'text-anchor': 'end' }, t === 0 ? '0' : formatDuration(t)));
  }

  const bars = data.map((d, i) => {
    if (!(d.value > 0)) return null;
    const x = m.left + i * band + (band - bw) / 2;
    const h = Math.max(1, y(0) - y(d.value));
    const p = svgEl('path', { d: columnPath(x, y(0) - h, bw, h), class: 'bar' });
    svg.append(p);
    return p;
  });

  if (goal > 0) {
    svg.append(svgEl('line', { x1: m.left, x2: width - m.right, y1: y(goal), y2: y(goal), class: 'goal-line' }));
    svg.append(svgEl('text', { x: width - m.right, y: y(goal) - 5, class: 'axis-text goal-text', 'text-anchor': 'end' }, `Goal ${formatDuration(goal)}`));
  }

  // Selective direct label: only the peak column carries its value.
  if (peak > 0) {
    const i = data.findIndex((d) => d.value === peak);
    const cx = m.left + i * band + band / 2;
    const anchor = cx < m.left + 30 ? 'start' : cx > width - m.right - 30 ? 'end' : 'middle';
    svg.append(svgEl('text', { x: cx, y: y(peak) - 6, class: 'value-text', 'text-anchor': anchor }, formatDuration(peak)));
  }

  for (const { index, text } of xLabels) {
    const cx = m.left + index * band + band / 2;
    const anchor = index === 0 && band < 30 ? 'start' : index === data.length - 1 && band < 30 ? 'end' : 'middle';
    svg.append(svgEl('text', { x: cx, y: height - 8, class: 'axis-text', 'text-anchor': anchor }, text));
  }

  // Hit targets: the whole column band, taller than the mark.
  data.forEach((d, i) => {
    const hit = svgEl('rect', { x: m.left + i * band, y: m.top, width: band, height: ph, class: 'hit' });
    hit.addEventListener('pointermove', (e) => {
      bars.forEach((b) => b && b.classList.toggle('dim', b !== bars[i]));
      showTip(e, d.tip);
    });
    hit.addEventListener('pointerleave', () => {
      bars.forEach((b) => b && b.classList.remove('dim'));
      hideTip();
    });
    svg.append(hit);
  });

  container.append(svg);
}

// ------------------------------------------------------------------ bar list

/** Horizontal bars in HTML. rows: [{ name, value, tip }] */
export function barList(container, rows, { emptyText = 'No data yet.' } = {}) {
  container.replaceChildren();
  if (!rows.length) {
    container.append(el('p', { class: 'muted small', text: emptyText }));
    return;
  }
  const max = Math.max(...rows.map((r) => r.value), 1);
  const list = el('div', { class: 'barlist', role: 'list' });
  for (const r of rows) {
    const pct = (r.value / max) * 100;
    const row = el('div', { class: 'barlist-row', role: 'listitem' },
      el('div', { class: 'barlist-name', text: r.name, title: r.name }),
      el('div', { class: 'barlist-track' },
        el('div', { class: 'barlist-bar', style: { width: `calc((100% - 64px) * ${(pct / 100).toFixed(4)})` } }),
        el('span', { class: 'barlist-value', text: formatDuration(r.value) })));
    row.addEventListener('pointermove', (e) => showTip(e, r.tip));
    row.addEventListener('pointerleave', hideTip);
    list.append(row);
  }
  container.append(list);
}

// ------------------------------------------------------------------ heatmap

export function heatLevel(ms, goalMs) {
  if (!(ms > 0)) return 0;
  const r = ms / goalMs;
  if (r < 0.25) return 1;
  if (r < 0.5) return 2;
  if (r < 1) return 3;
  if (r < 1.5) return 4;
  return 5;
}

/**
 * Calendar heatmap: columns are weeks (Monday first), rows are weekdays.
 * cells: [{ day, week, dow, ms, tip }]
 */
export function heatmap(container, { cells, weeks, goalMs, monthLabel, dayLabels, ariaLabel }) {
  container.replaceChildren();
  const avail = Math.floor(container.clientWidth);
  const left = 34;
  const top = 18;
  const gap = 3;
  // Show as many recent weeks as fit at a comfortable cell size (up to `weeks`).
  const shown = Math.max(8, Math.min(weeks, Math.floor((avail - left) / (13 + gap))));
  const cell = Math.max(9, Math.min(16, Math.floor((avail - left) / shown) - gap));
  const step = cell + gap;
  const width = left + shown * step;
  const offset = weeks - shown;
  cells = cells.filter((c) => c.week >= offset).map((c) => ({ ...c, week: c.week - offset }));
  weeks = shown;
  const height = top + 7 * step;
  const svg = svgEl('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': ariaLabel, class: 'chart heatmap' });

  dayLabels.forEach((text, r) => {
    if (text) svg.append(svgEl('text', { x: 0, y: top + r * step + cell - 1, class: 'axis-text' }, text));
  });

  let lastMonth = '';
  for (const c of cells) {
    if (c.dow === 0) {
      const mLabel = monthLabel(c.day);
      if (mLabel !== lastMonth && c.week < weeks - 1) {
        svg.append(svgEl('text', { x: left + c.week * step, y: 11, class: 'axis-text' }, mLabel));
        lastMonth = mLabel;
      }
    }
    const rect = svgEl('rect', {
      x: left + c.week * step,
      y: top + c.dow * step,
      width: cell,
      height: cell,
      rx: 3,
      class: `heat heat-${heatLevel(c.ms, goalMs)}`,
    });
    rect.addEventListener('pointermove', (e) => showTip(e, c.tip));
    rect.addEventListener('pointerleave', hideTip);
    svg.append(rect);
  }
  container.append(svg);
}
