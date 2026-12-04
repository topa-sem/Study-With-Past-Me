// Pure study-habit statistics computed from the session log.

import { dayKey, addDays, keyToDate } from './util.js';

function spansOf(s) {
  if (Array.isArray(s.spans) && s.spans.length) return s.spans;
  return [[s.startedAt, s.startedAt + s.activeMs]];
}

/**
 * @param sessions  session log from the main process
 * @param opts      { now, startHour, goalMin, rangeDays (0 = all time) }
 */
export function computeStats(sessions, { now = Date.now(), startHour = 0, goalMin = 120, rangeDays = 30 } = {}) {
  const done = sessions.filter((s) => s.status === 'done' && s.activeMs > 0);
  const today = dayKey(now, startHour);
  const goalMs = goalMin * 60000;

  const byDay = new Map();
  for (const s of done) {
    const d = byDay.get(s.day) || { ms: 0, sessions: 0 };
    d.ms += s.activeMs;
    d.sessions += 1;
    byDay.set(s.day, d);
  }
  const msOn = (k) => (byDay.get(k) ? byDay.get(k).ms : 0);

  // Streaks: consecutive study days. Today not studied yet doesn't break the streak.
  let current = 0;
  let cursor = byDay.has(today) ? today : addDays(today, -1);
  while (byDay.has(cursor)) { current += 1; cursor = addDays(cursor, -1); }
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of [...byDay.keys()].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }

  // This week (Monday start) vs the same days of last week.
  const dow = (keyToDate(today).getDay() + 6) % 7;
  let weekMs = 0;
  let lastWeekMs = 0;
  for (let i = 0; i <= dow; i++) {
    weekMs += msOn(addDays(today, -i));
    lastWeekMs += msOn(addDays(today, -i - 7));
  }

  // The selected range.
  const allDays = [...byDay.keys()].sort();
  const first = allDays[0] || today;
  const rangeStart = rangeDays ? addDays(today, -(rangeDays - 1)) : first < today ? first : today;
  const daily = [];
  for (let d = rangeStart; d <= today; d = addDays(d, 1)) {
    const v = byDay.get(d);
    daily.push({ day: d, ms: v ? v.ms : 0, sessions: v ? v.sessions : 0 });
  }
  const inRange = done.filter((s) => s.day >= rangeStart && s.day <= today);
  const rangeMs = inRange.reduce((n, s) => n + s.activeMs, 0);
  const studyDays = daily.filter((d) => d.ms > 0).length;
  const goalDays = daily.filter((d) => d.ms >= goalMs).length;

  // Minutes studied in each hour of the day.
  const hourly = new Array(24).fill(0);
  for (const s of inRange) {
    for (const [a, b] of spansOf(s)) {
      let t = a;
      while (t < b) {
        const d = new Date(t);
        const next = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
        const end = Math.min(b, next);
        hourly[d.getHours()] += end - t;
        t = end;
      }
    }
  }

  const subjectMap = new Map();
  for (const s of inRange) {
    const k = s.subject || '';
    subjectMap.set(k, (subjectMap.get(k) || 0) + s.activeMs);
  }
  const subjects = [...subjectMap.entries()]
    .map(([name, ms]) => ({ name, ms }))
    .sort((a, b) => b.ms - a.ms);

  // Last 53 weeks for the calendar heatmap (the chart shows as many as fit), Monday-first columns.
  const weeks = 53;
  const heatStart = addDays(today, -dow - (weeks - 1) * 7);
  const heat = [];
  for (let w = 0; w < weeks; w++) {
    for (let r = 0; r < 7; r++) {
      const d = addDays(heatStart, w * 7 + r);
      if (d > today) continue;
      const v = byDay.get(d);
      heat.push({ day: d, week: w, dow: r, ms: v ? v.ms : 0, sessions: v ? v.sessions : 0 });
    }
  }

  return {
    today,
    goalMs,
    todayMs: msOn(today),
    weekMs,
    lastWeekMs,
    currentStreak: current,
    longestStreak: longest,
    totalMs: done.reduce((n, s) => n + s.activeMs, 0),
    totalSessions: done.length,
    range: {
      start: rangeStart,
      days: daily.length,
      ms: rangeMs,
      sessions: inRange.length,
      studyDays,
      goalDays,
      avgPerStudyDay: studyDays ? rangeMs / studyDays : 0,
      avgSession: inRange.length ? rangeMs / inRange.length : 0,
      list: [...inRange].sort((a, b) => b.startedAt - a.startedAt),
    },
    daily,
    hourly,
    subjects,
    heat,
    heatWeeks: weeks,
  };
}
