// Settings: camera & file size, how many past selves to keep, study preferences.

import { el, icon, formatDuration, formatHour } from './util.js';
import {
  CODEC_LABELS, QUALITY_LABELS, RESOLUTION_LABELS, FRAME_RATES,
  supportedCodecs, pickCodec, targetKbps, mbPerHour, listCameras,
} from './media.js';

const api = window.api;
const CAMERA_KEYS = ['cameraId', 'resolution', 'fps'];

export class SettingsView {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('settings');
  }

  async enter() {
    const [cameras, sessions] = await Promise.all([listCameras(), api.listSessions()]);
    this.cameras = cameras;
    this.avgDailyMs = averageDailyMs(sessions);
    this.render();
  }

  leave() {}

  async save(patch) {
    const s = this.app.settings;
    if (patch.keepPast !== undefined && patch.keepPast < s.keepPast) {
      const rec = await api.listRecordings();
      const pastCount = rec.days.filter((d) => !d.isToday).length;
      const extra = pastCount - patch.keepPast;
      if (extra > 0) {
        const ok = await this.app.confirm({
          title: 'Delete older recordings?',
          message: `Keeping ${patch.keepPast} past ${patch.keepPast === 1 ? 'self' : 'selves'} deletes the ${extra} oldest ${extra === 1 ? 'recording' : 'recordings'} right away. Your stats are kept.`,
          confirmLabel: 'Delete and save',
          danger: true,
        });
        if (!ok) { this.render(); return; }
      }
    }
    try {
      const res = await api.setSettings(patch);
      this.app.applySettings(res.settings, Object.keys(patch));
      if (res.deletedDays.length) {
        this.app.toast(`Deleted ${res.deletedDays.length} older ${res.deletedDays.length === 1 ? 'recording' : 'recordings'}.`);
      }
      if (CAMERA_KEYS.some((k) => k in patch) && this.app.recording) {
        this.app.toast('Camera changes apply to your next session.');
      }
      this.flashSaved();
      this.renderEstimate();
    } catch (err) {
      this.app.toast(err.message, { kind: 'error' });
    }
  }

  flashSaved() {
    const tag = this.root.querySelector('.saved-tag');
    if (!tag) return;
    tag.classList.add('show');
    clearTimeout(this.savedTimer);
    this.savedTimer = setTimeout(() => tag.classList.remove('show'), 1400);
  }

  render() {
    const s = this.app.settings;
    const sup = supportedCodecs();
    const root = this.root;
    root.replaceChildren();

    root.append(el('header', { class: 'page-head' },
      el('div', {}, el('h1', { text: 'Settings' }), el('p', { class: 'muted', text: 'Changes save automatically.' })),
      el('span', { class: 'saved-tag' }, icon('check', 16), 'Saved')));

    // ---- recording
    const cameraOpts = [{ value: '', label: 'Default camera' }]
      .concat(this.cameras.map((c, i) => ({ value: c.deviceId, label: c.label || `Camera ${i + 1}` })));
    if (s.cameraId && !cameraOpts.some((o) => o.value === s.cameraId)) cameraOpts.push({ value: s.cameraId, label: 'Saved camera (not connected)' });

    this.estimateEl = el('div', { class: 'estimate' });
    root.append(section('Camera & file size', [
      row('Camera', null, select(cameraOpts, s.cameraId, (v) => this.save({ cameraId: v }))),
      row('Resolution', 'Lower resolution means much smaller files.',
        select(Object.entries(RESOLUTION_LABELS).map(([value, label]) => ({ value, label })), s.resolution, (v) => this.save({ resolution: v }))),
      row('Frame rate', 'Studying is mostly still, so 8–12 fps looks fine and saves space.',
        select(FRAME_RATES.map((f) => ({ value: String(f), label: `${f} fps` })), String(s.fps), (v) => this.save({ fps: Number(v) }))),
      row('Quality', 'Bitrate of the recording.',
        select(Object.entries(QUALITY_LABELS).map(([value, label]) => ({ value, label })), s.quality, (v) => this.save({ quality: v }))),
      row('Video format', 'All formats are WebM. AV1 makes the smallest files but uses more CPU while recording.',
        select(Object.entries(CODEC_LABELS).map(([value, label]) => ({
          value,
          label: value === 'auto' || sup[value] ? label : `${label} (not available)`,
          disabled: value !== 'auto' && !sup[value],
        })), s.codec, (v) => this.save({ codec: v }))),
      this.estimateEl,
    ]));
    this.renderEstimate();

    // ---- past selves & storage
    const dirBusy = this.app.recording;
    const dirText = el('code', { class: 'path', text: s.recordingsDir || 'Default (app data folder)', title: s.recordingsDir || '' });
    root.append(section('Past selves & storage', [
      row('Past selves to keep', 'How many previous study days are kept and join your call. Older recordings are deleted automatically.',
        number(s.keepPast, { min: 1, max: 60, suffix: 'days' }, (v) => this.save({ keepPast: v }))),
      row('When a past self\'s video ends', 'Loop keeps them in the call. Leave makes them drop out once you have outlasted them.',
        select([{ value: 'loop', label: 'Loop (stay in the call)' }, { value: 'leave', label: 'Leave the call' }], s.onPastEnd, (v) => this.save({ onPastEnd: v }))),
      row('Recordings folder', dirBusy ? 'Finish your session to change the folder.' : 'Existing recordings are moved to the new folder.',
        el('div', { class: 'dir-control' }, dirText,
          el('div', { class: 'btn-row' },
            el('button', { class: 'btn', disabled: dirBusy, onclick: () => this.changeDir() }, 'Change…'),
            s.recordingsDir ? el('button', { class: 'btn ghost', disabled: dirBusy, onclick: () => this.resetDir() }, 'Use default') : null,
            el('button', { class: 'btn ghost', onclick: () => api.openRecordingsDir() }, icon('folder', 16), 'Open')))),
    ]));

    // ---- study
    root.append(section('Study', [
      row('Daily goal', 'Used for the progress bar, goal notifications and the dashboard.',
        number(s.dailyGoalMin, { min: 5, max: 1440, step: 5, suffix: 'min' }, (v) => this.save({ dailyGoalMin: v }), formatDuration)),
      row('A new day starts at', 'For night owls: a session at 1 AM still counts for the previous day if this is later than 1 AM.',
        select(Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: formatHour(h) })), String(s.dayStartHour), (v) => this.save({ dayStartHour: Number(v) }))),
      row('Ignore sessions shorter than', 'Very short sessions (like a quick test) are not recorded or counted.',
        number(s.minSessionMin, { min: 0, max: 120, suffix: 'min' }, (v) => this.save({ minSessionMin: v }))),
    ]));

    // ---- look & sound
    root.append(section('Look & sound', [
      row('Mirror video', 'Show everyone like a mirror, the way you are used to seeing yourself.',
        toggle(s.mirror, (v) => this.save({ mirror: v }))),
      row('Sounds', 'Chimes when past selves join or leave and when you reach a goal.',
        toggle(s.sounds, (v) => this.save({ sounds: v }))),
    ]));

    root.append(el('p', { class: 'muted small about' },
      `Study With Past Me ${this.app.info.version} · data folder: `,
      el('code', { text: this.app.info.dataDir })));
  }

  renderEstimate() {
    if (!this.estimateEl) return;
    const s = this.app.settings;
    const codec = pickCodec(s.codec);
    const kbps = targetKbps(s, codec.key);
    const perHour = mbPerHour(kbps);
    const dailyH = (this.avgDailyMs || s.dailyGoalMin * 60000) / 3600000;
    const maxMb = perHour * dailyH * (s.keepPast + 1);
    const fmtMb = (mb) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.round(mb)} MB`);
    this.estimateEl.replaceChildren(
      icon('info', 18),
      el('div', {},
        el('strong', { text: `Up to ≈ ${perHour < 10 ? perHour.toFixed(1) : Math.round(perHour)} MB per hour of study` }),
        el('div', { class: 'muted small', text: `${codec.key === 'default' ? 'Browser default' : codec.key.toUpperCase()} at ${kbps} kbps. With ${s.keepPast} past ${s.keepPast === 1 ? 'self' : 'selves'} plus today at about ${formatDuration(dailyH * 3600000)} a day, recordings use around ${fmtMb(maxMb)} at most.` })));
  }

  async changeDir() {
    try {
      const res = await api.changeRecordingsDir();
      if (res) { this.app.applySettings(res, ['recordingsDir']); this.render(); this.app.toast('Recordings moved.'); }
    } catch (err) {
      this.app.toast(err.message, { kind: 'error' });
    }
  }

  async resetDir() {
    try {
      const res = await api.resetRecordingsDir();
      this.app.applySettings(res, ['recordingsDir']);
      this.render();
      this.app.toast('Recordings moved back to the default folder.');
    } catch (err) {
      this.app.toast(err.message, { kind: 'error' });
    }
  }
}

function averageDailyMs(sessions) {
  const byDay = new Map();
  for (const s of sessions) if (s.status === 'done') byDay.set(s.day, (byDay.get(s.day) || 0) + s.activeMs);
  const recent = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 30);
  if (recent.length < 3) return 0;
  return recent.reduce((n, [, ms]) => n + ms, 0) / recent.length;
}

// ------------------------------------------------------------------ form bits

function section(title, rows) {
  return el('section', { class: 'card settings-section' }, el('h2', { text: title }), ...rows);
}

function row(label, desc, control) {
  return el('div', { class: 'setting-row' },
    el('div', { class: 'setting-text' },
      el('div', { class: 'setting-label', text: label }),
      desc ? el('div', { class: 'muted small', text: desc }) : null),
    el('div', { class: 'setting-control' }, control));
}

function select(options, value, onChange) {
  const node = el('select', { class: 'input' },
    options.map((o) => el('option', { value: o.value, text: o.label, disabled: o.disabled || null })));
  node.value = value;
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

function number(value, { min, max, step = 1, suffix }, onChange, preview) {
  const input = el('input', { class: 'input num-input', type: 'number', min, max, step, value });
  const hint = preview ? el('span', { class: 'muted small', text: preview(value * 60000) }) : null;
  const commit = () => {
    let v = Math.round(Number(input.value));
    if (!Number.isFinite(v)) v = value;
    v = Math.min(max, Math.max(min, v));
    input.value = v;
    if (hint) hint.textContent = preview(v * 60000);
    if (v !== value) { value = v; onChange(v); }
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return el('div', { class: 'num-wrap' }, input, el('span', { class: 'muted small', text: suffix }), hint);
}

function toggle(checked, onChange) {
  const input = el('input', { type: 'checkbox', class: 'toggle-input' });
  input.checked = !!checked;
  input.addEventListener('change', () => onChange(input.checked));
  return el('label', { class: 'toggle' }, input, el('span', { class: 'toggle-track' }, el('span', { class: 'toggle-knob' })));
}
