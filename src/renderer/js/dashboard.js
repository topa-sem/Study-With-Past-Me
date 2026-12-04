// Dashboard: today's progress, streaks, a 6-month calendar, and range-scoped charts.

import {
  el, icon, formatDuration, formatHours, formatDay, formatShortDate, formatWeekday, formatMonth,
  formatTime, formatHour, addDays, keyToDate,
} from './util.js';
import { computeStats } from './stats.js';
import { columnChart, barList, heatmap, hideTip } from './charts.js';

const api = window.api;
const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 0, label: 'All time' },
];

function debounce(fn, ms) {
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export class Dashboard {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('dashboard');
    this.rangeDays = 30;
    this.sessions = [];
    this.visible = false;
    this.lastWidth = 0;
    new ResizeObserver(debounce(() => {
      if (this.visible && this.st && this.root.clientWidth !== this.lastWidth) this.drawCharts();
    }, 120)).observe(this.root);
  }

  async enter() {
    this.visible = true;
    this.sessions = await api.listSessions();
    this.render();
  }

  leave() {
    this.visible = false;
    hideTip();
  }

  compute() {
    const s = this.app.settings;
    this.st = computeStats(this.sessions, { startHour: s.dayStartHour, goalMin: s.dailyGoalMin, rangeDays: this.rangeDays });
    return this.st;
  }

  render() {
    const st = this.compute();
    const root = this.root;
    root.replaceChildren();

    root.append(el('header', { class: 'page-head' },
      el('div', {},
        el('h1', { text: 'Dashboard' }),
        el('p', { class: 'muted', text: 'Your study habits at a glance.' }))));

    if (!st.totalSessions && !this.app.recording) {
      root.append(el('div', { class: 'card empty-card' },
        icon('chart', 30),
        el('h2', { text: 'No study sessions yet' }),
        el('p', { class: 'muted', text: 'Start a session in the Study room. Your time, streaks and habits will show up here.' }),
        el('button', { class: 'btn btn-go', onclick: () => this.app.go('study') }, icon('play'), 'Go to Study room')));
      return;
    }

    // ---- headline: today + unscoped stat tiles
    const pct = Math.min(100, (st.todayMs / st.goalMs) * 100);
    const reached = st.todayMs >= st.goalMs;
    const delta = st.weekMs - st.lastWeekMs;
    root.append(el('div', { class: 'stat-grid' },
      el('div', { class: 'card hero-card' },
        el('div', { class: 'stat-label', text: 'Today' }),
        el('div', { class: 'hero-value', text: formatDuration(st.todayMs) }),
        el('div', { class: 'meter', role: 'progressbar', 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Daily goal progress' },
          el('div', { class: 'meter-fill', style: { width: `${pct}%` } })),
        el('div', { class: `stat-note ${reached ? 'good' : ''}` },
          reached ? icon('check', 16) : null,
          reached
            ? `Daily goal of ${formatDuration(st.goalMs)} reached`
            : `${Math.round(pct)}% of your ${formatDuration(st.goalMs)} daily goal · ${formatDuration(st.goalMs - st.todayMs)} to go`)),
      this.tile('This week', formatDuration(st.weekMs),
        delta === 0 ? 'Same as last week so far'
          : `${delta > 0 ? '▲' : '▼'} ${formatDuration(Math.abs(delta))} vs last week so far`,
        delta > 0 ? 'good' : ''),
      this.tile('Current streak', plural(st.currentStreak, 'day'), `Best: ${plural(st.longestStreak, 'day')}`, '', 'flame'),
      this.tile('All time', formatHours(st.totalMs), plural(st.totalSessions, 'session'))));

    // ---- calendar
    this.heatBox = el('div', { class: 'heat-box' });
    root.append(el('section', { class: 'card' },
      el('div', { class: 'card-head' },
        el('div', {},
          el('h2', { text: 'Study calendar' }),
          el('p', { class: 'muted small', text: 'Each square is a study day. Brighter means more time; the two brightest steps mean you met your daily goal.' })),
        this.heatLegend()),
      this.heatBox));

    // ---- range filter (scopes everything below)
    const seg = el('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Time range' });
    for (const r of RANGES) {
      seg.append(el('button', {
        class: r.days === this.rangeDays ? 'on' : '',
        role: 'tab',
        'aria-selected': r.days === this.rangeDays ? 'true' : 'false',
        text: r.label,
        onclick: () => { this.rangeDays = r.days; this.render(); },
      }));
    }
    const rg = st.range;
    root.append(el('div', { class: 'filter-row' }, seg,
      el('span', { class: 'muted small', text: `${formatDay(rg.start)} – ${formatDay(st.today)}` })));

    root.append(el('div', { class: 'stat-grid small-tiles' },
      this.tile('Studied', formatHours(rg.ms), plural(rg.sessions, 'session')),
      this.tile('Study days', `${rg.studyDays} of ${rg.days}`, rg.days ? `${Math.round((rg.studyDays / rg.days) * 100)}% of days` : ''),
      this.tile('Daily goal met', plural(rg.goalDays, 'day'), `Goal: ${formatDuration(st.goalMs)} a day`),
      this.tile('Average', formatDuration(rg.avgPerStudyDay), `per study day · ${formatDuration(rg.avgSession)} per session`)));

    this.dailyBox = el('div', { class: 'chart-box' });
    this.hourBox = el('div', { class: 'chart-box' });
    this.subjectBox = el('div', {});
    root.append(el('section', { class: 'card' },
      el('div', { class: 'card-head' }, el('h2', { text: 'Daily study time' })),
      this.dailyBox));
    root.append(el('div', { class: 'two-col' },
      el('section', { class: 'card' },
        el('div', { class: 'card-head' },
          el('div', {}, el('h2', { text: 'When you study' }),
            el('p', { class: 'muted small', text: 'Total time in each hour of the day' }))),
        this.hourBox),
      el('section', { class: 'card' },
        el('div', { class: 'card-head' },
          el('div', {}, el('h2', { text: 'Subjects' }),
            el('p', { class: 'muted small', text: 'Time per subject in this range' }))),
        this.subjectBox)));

    root.append(this.sessionsTable(rg.list));
    this.drawCharts();
  }

  tile(label, value, note, noteClass = '', iconName = null) {
    return el('div', { class: 'card stat-card' },
      el('div', { class: 'stat-label' }, iconName ? icon(iconName, 16) : null, label),
      el('div', { class: 'stat-value', text: value }),
      note ? el('div', { class: `stat-note ${noteClass}`, text: note }) : null);
  }

  heatLegend() {
    const sw = (lvl) => el('span', { class: `swatch heat-${lvl}` });
    return el('div', { class: 'heat-legend small muted' }, 'Less', sw(0), sw(1), sw(2), sw(3), sw(4), sw(5), 'More');
  }

  drawCharts() {
    const st = this.st;
    if (!st || !this.dailyBox) return;
    this.lastWidth = this.root.clientWidth;

    // Monday-first day initials from real dates so they follow the locale.
    const monday = addDays(st.today, -((keyToDate(st.today).getDay() + 6) % 7));
    const dayLabels = [0, 1, 2, 3, 4, 5, 6].map((i) => (i % 2 === 0 && i < 6 ? formatWeekday(addDays(monday, i)) : ''));
    heatmap(this.heatBox, {
      cells: st.heat.map((c) => ({
        ...c,
        tip: [{ value: c.ms ? formatDuration(c.ms) : 'No study', label: formatDay(c.day) }]
          .concat(c.sessions ? [{ label: plural(c.sessions, 'session') }] : []),
      })),
      weeks: st.heatWeeks,
      goalMs: st.goalMs,
      monthLabel: formatMonth,
      dayLabels,
      ariaLabel: 'Study time per day, recent weeks',
    });

    const n = st.daily.length;
    const width = this.dailyBox.clientWidth || 600;
    const maxLabels = Math.max(2, Math.floor((width - 64) / 60));
    const every = Math.max(1, Math.ceil(n / maxLabels));
    const xLabels = [];
    for (let i = n - 1; i >= 0; i -= every) {
      xLabels.push({ index: i, text: n <= 7 ? formatWeekday(st.daily[i].day) : formatShortDate(st.daily[i].day) });
    }
    columnChart(this.dailyBox, {
      data: st.daily.map((d) => ({
        key: d.day,
        value: d.ms,
        tip: [{ value: d.ms ? formatDuration(d.ms) : 'No study', label: formatDay(d.day) }]
          .concat(d.sessions ? [{ label: plural(d.sessions, 'session') }] : []),
      })),
      xLabels,
      goal: st.goalMs,
      ariaLabel: 'Study time per day',
    });

    columnChart(this.hourBox, {
      data: st.hourly.map((ms, h) => ({
        key: h,
        value: ms,
        tip: [{ value: ms ? formatDuration(ms) : 'No study', label: `${formatHour(h)} – ${formatHour((h + 1) % 24)}` }],
      })),
      xLabels: [0, 6, 12, 18].map((h) => ({ index: h, text: formatHour(h) })),
      height: 200,
      ariaLabel: 'Study time by hour of day',
    });

    const total = st.subjects.reduce((s, x) => s + x.ms, 0) || 1;
    let rows = st.subjects.map((s) => ({ name: s.name || 'No subject', value: s.ms }));
    if (rows.length > 7) {
      const rest = rows.slice(6).reduce((s, r) => s + r.value, 0);
      rows = [...rows.slice(0, 6), { name: 'Other', value: rest }];
    }
    barList(this.subjectBox, rows.map((r) => ({
      ...r,
      tip: [{ value: formatDuration(r.value), label: `${r.name} · ${Math.round((r.value / total) * 100)}% of your time` }],
    })), { emptyText: 'Nothing studied in this range yet.' });
  }

  sessionsTable(list) {
    const shown = list.slice(0, 100);
    const body = el('tbody', {}, shown.map((s) => el('tr', {},
      el('td', { text: formatDay(s.day) }),
      el('td', { text: formatTime(s.startedAt) }),
      el('td', { class: 'num', text: formatDuration(s.activeMs) }),
      el('td', { class: 'num', text: s.breaks ? `${s.breaks} · ${formatDuration(s.breakMs)}` : '—' }),
      el('td', { class: 'subject-cell', text: s.subject || '—', title: s.subject || '' }),
      el('td', {}, el('span', {
        class: `tag ${s.files && s.files.length ? 'kept' : ''}`,
        text: s.files && s.files.length ? 'Kept' : s.recordingDeleted ? 'Deleted (old)' : 'None',
      })))));
    return el('section', { class: 'card' },
      el('div', { class: 'card-head' },
        el('div', {}, el('h2', { text: 'Sessions' }),
          el('p', { class: 'muted small', text: list.length > shown.length ? `Latest ${shown.length} of ${list.length}` : plural(list.length, 'session') }))),
      shown.length
        ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
          el('thead', {}, el('tr', {},
            el('th', { text: 'Day' }), el('th', { text: 'Started' }), el('th', { class: 'num', text: 'Studied' }),
            el('th', { class: 'num', text: 'Breaks' }), el('th', { text: 'Subject' }), el('th', { text: 'Recording' }))),
          body))
        : el('p', { class: 'muted small', text: 'No sessions in this range.' }));
  }
}
