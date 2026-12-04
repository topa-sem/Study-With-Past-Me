// Recordings: what is stored, how much space it takes, play or delete a day.

import {
  el, icon, formatDuration, formatBytes, formatDayLong, relativeDay,
} from './util.js';
import { pickCodec, targetKbps, mbPerHour } from './media.js';

const api = window.api;

export class RecordingsView {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('recordings');
  }

  async enter() {
    this.data = await api.listRecordings();
    this.render();
  }

  leave() {
    for (const v of this.root.querySelectorAll('video')) v.pause();
  }

  render() {
    const { settings } = this.app;
    const data = this.data;
    const root = this.root;
    root.replaceChildren();

    const past = data.days.filter((d) => !d.isToday);
    const codec = pickCodec(settings.codec);
    const perHour = mbPerHour(targetKbps(settings, codec.key));

    root.append(el('header', { class: 'page-head' },
      el('div', {},
        el('h1', { text: 'Recordings' }),
        el('p', { class: 'muted', text: `Today plus your ${settings.keepPast} most recent study ${settings.keepPast === 1 ? 'day is' : 'days are'} kept. Older days are deleted automatically. Your stats are never deleted.` }))));

    root.append(el('section', { class: 'card storage-card' },
      el('div', { class: 'storage-main' },
        el('div', {},
          el('div', { class: 'stat-label', text: 'Space used' }),
          el('div', { class: 'stat-value', text: formatBytes(data.totalBytes) })),
        el('div', {},
          el('div', { class: 'stat-label', text: 'Past selves stored' }),
          el('div', { class: 'stat-value', text: `${Math.min(past.length, settings.keepPast)} of ${settings.keepPast}` })),
        el('div', {},
          el('div', { class: 'stat-label', text: 'Current settings' }),
          el('div', { class: 'stat-value', text: `≤ ${perHour < 10 ? perHour.toFixed(1) : Math.round(perHour)} MB/h` }))),
      el('div', { class: 'storage-path' },
        el('code', { class: 'path', text: data.dir, title: data.dir }),
        el('button', { class: 'btn', onclick: () => api.openRecordingsDir() }, icon('folder', 18), 'Open folder'))));

    if (!data.days.length) {
      root.append(el('div', { class: 'card empty-card' },
        icon('film', 30),
        el('h2', { text: 'No recordings yet' }),
        el('p', { class: 'muted', text: 'Your study sessions are recorded here. Tomorrow, today\'s recording joins your study call.' })));
      return;
    }

    root.append(el('div', { class: 'rec-grid' }, data.days.map((d) => this.dayCard(d))));
  }

  dayCard(d) {
    const { settings } = this.app;
    const recordingNow = d.files.some((f) => f.recording);
    const label = relativeDay(d.day, this.data.today);
    const thumb = el('video', { preload: 'metadata', class: settings.mirror ? 'mirror' : '' });
    thumb.muted = true;
    const firstDone = d.files.find((f) => !f.recording);
    if (firstDone) thumb.src = `${firstDone.url}#t=1`;

    const parts = d.files.length;
    const meta = [
      d.ms ? formatDuration(d.ms) : null,
      formatBytes(d.bytes),
      parts > 1 ? `${parts} parts` : null,
    ].filter(Boolean).join(' · ');

    return el('article', { class: 'card rec-card' },
      el('div', { class: 'rec-thumb', onclick: () => firstDone && this.play(d) }, thumb,
        recordingNow ? el('span', { class: 'badge rec' }, el('span', { class: 'rec-dot' }), 'Recording now') : null,
        d.isToday ? null : el('span', { class: 'badge', text: 'Joins your calls' })),
      el('div', { class: 'rec-body' },
        el('div', { class: 'rec-title', text: label }),
        el('div', { class: 'muted small', text: formatDayLong(d.day) }),
        el('div', { class: 'rec-meta small', text: meta }),
        d.subjects.length ? el('div', { class: 'chips' }, d.subjects.slice(0, 4).map((s) => el('span', { class: 'chip', text: s }))) : null),
      el('div', { class: 'rec-actions' },
        el('button', { class: 'btn', disabled: !firstDone, onclick: () => this.play(d) }, icon('play', 16), 'Play'),
        el('button', {
          class: 'btn ghost danger-text',
          disabled: recordingNow,
          title: recordingNow ? 'Finish the session first' : 'Delete this day\'s recording',
          onclick: () => this.remove(d, label),
        }, icon('trash', 16), 'Delete')));
  }

  play(d) {
    const files = d.files.filter((f) => !f.recording);
    if (!files.length) return;
    let idx = 0;
    const video = el('video', { controls: true, autoplay: true, class: `player ${this.app.settings.mirror ? 'mirror' : ''}` });
    video.muted = true;
    const partBar = el('div', { class: 'parts' });
    const load = (i) => {
      idx = i;
      video.src = files[i].url;
      video.play().catch(() => {});
      for (const [j, b] of [...partBar.children].entries()) b.classList.toggle('on', j === i);
    };
    if (files.length > 1) {
      files.forEach((f, i) => partBar.append(el('button', {
        class: 'chip-btn',
        text: `Part ${i + 1}${f.ms ? ` · ${formatDuration(f.ms)}` : ''}`,
        onclick: () => load(i),
      })));
    }
    video.addEventListener('ended', () => { if (idx + 1 < files.length) load(idx + 1); });
    load(0);
    this.app.modal({
      title: `${relativeDay(d.day, this.data.today)} · ${formatDayLong(d.day)}`,
      body: el('div', { class: 'player-wrap' }, video, files.length > 1 ? partBar : null),
      actions: [{ label: 'Close', value: true }],
      wide: true,
      onClose: () => { video.pause(); video.removeAttribute('src'); video.load(); },
    });
  }

  async remove(d, label) {
    const ok = await this.app.confirm({
      title: label === 'Today' ? "Delete today's recording?" : `Delete the recording from ${formatDayLong(d.day)}?`,
      message: 'The video is removed from your disk. Your study stats for that day are kept.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteRecording(d.day);
      this.app.toast('Recording deleted.');
    } catch (err) {
      this.app.toast(err.message, { kind: 'error' });
    }
    this.app.sessionsChanged();
    await this.enter();
  }
}
