// Small shared helpers: formatting, study-day keys, DOM building.

const pad = (n) => String(n).padStart(2, '0');

/** Study-day key (YYYY-MM-DD). A day starts at `startHour`, so 1 AM can still be "yesterday". */
export function dayKey(ts, startHour = 0) {
  const d = new Date(ts - startHour * 3600 * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function keyToDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // noon avoids DST edge cases
}

export function addDays(key, n) {
  const d = keyToDate(key);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function daysBetween(fromKey, toKey) {
  return Math.round((keyToDate(toKey) - keyToDate(fromKey)) / 86400000);
}

export function relativeDay(key, todayKey) {
  const n = daysBetween(key, todayKey);
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  if (n > 1) return `${n} days ago`;
  return 'Later';
}

const fmtCache = {};
function fmt(opts) {
  const k = JSON.stringify(opts);
  return (fmtCache[k] ||= new Intl.DateTimeFormat(undefined, opts));
}

export const formatDay = (key) => fmt({ weekday: 'short', month: 'short', day: 'numeric' }).format(keyToDate(key));
export const formatDayLong = (key) => fmt({ weekday: 'long', month: 'long', day: 'numeric' }).format(keyToDate(key));
export const formatShortDate = (key) => fmt({ month: 'short', day: 'numeric' }).format(keyToDate(key));
export const formatWeekday = (key) => fmt({ weekday: 'short' }).format(keyToDate(key));
export const formatMonth = (key) => fmt({ month: 'short' }).format(keyToDate(key));
export const formatTime = (ts) => fmt({ hour: 'numeric', minute: '2-digit' }).format(new Date(ts));
export const formatHour = (h) => fmt({ hour: 'numeric' }).format(new Date(2000, 0, 1, h));

/** 1h 23m / 45m / 0m */
export function formatDuration(ms) {
  const totalMin = Math.floor(Math.max(0, ms) / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  if (!m && ms > 0) return '<1m';
  return `${m}m`;
}

/** Compact hours for big totals: 12.5h, 128h */
export function formatHours(ms) {
  const h = ms / 3600000;
  if (h < 10) return formatDuration(ms);
  return `${h < 100 ? h.toFixed(1) : Math.round(h).toLocaleString()}h`;
}

/** 1:02:03 or 2:03 */
export function formatClock(ms, alwaysHours = false) {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h || alwaysHours ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** Tiny DOM builder. Text always goes through textContent. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'icon') node.append(icon(v));
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// --------------------------------------------------------------------- icons

const ICONS = {
  logo: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6" opacity=".55"/>',
  video: '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5l6-3.5v10l-6-3.5z"/>',
  chart: '<path d="M3 20.5h18"/><path d="M6.5 17v-5"/><path d="M11.5 17V6"/><path d="M16.5 17v-8"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 4v16M16.5 4v16M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21"/>',
  sliders: '<path d="M4 6h9M18 6h2M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15.5" cy="6" r="2.2"/><circle cx="9" cy="12" r="2.2"/><circle cx="17" cy="18" r="2.2"/>',
  coffee: '<path d="M4 9.5h12.5v4.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16.5 11h1.25a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5v2.5M12 3.5v2.5"/>',
  play: '<path d="M7.5 4.5l12 7.5-12 7.5z" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>',
  pin: '<path d="M12 16.5V22"/><path d="M8 3h8l-1.2 6.2L18.5 14h-13l3.7-4.8z"/>',
  trash: '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4.5l2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16.5 14.6A5 5 0 0 1 21.5 19.5"/>',
  flame: '<path d="M12 3c.5 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2.6 1.4-4 2-6.2 1.6 1 2.4 2.6 2.6 4.4C12.5 10 12.6 6.5 12 3z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/>',
  camoff: '<path d="M3 3l18 18"/><path d="M15.5 12.5v1.5a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 14V8.5A2.5 2.5 0 0 1 5 6h3"/><path d="M12 6h1a2.5 2.5 0 0 1 2.5 2.5v.5l6-3.5v10"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.5"/>',
};

export function icon(name, size = 20) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return span;
}

/** Fill every [data-icon] placeholder in static HTML. */
export function hydrateIcons(root = document) {
  for (const node of root.querySelectorAll('[data-icon]')) {
    const size = node.classList.contains('rail-logo') ? 26 : 20;
    node.replaceWith(Object.assign(icon(node.dataset.icon, size), { className: `icon ${node.className}`.trim() }));
  }
}
