// The study room: your live camera plus one tile per recorded past day, laid out
// like a video call. Starting a session records the camera and makes every past
// self "join"; breaks pause everyone; ending saves the recording for tomorrow.

import {
  el, icon, formatDuration, formatClock, formatDay, formatWeekday, relativeDay,
} from './util.js';
import {
  openCamera, pickCodec, targetKbps, cameraErrorMessage, parseResolution, FramePipeline,
} from './media.js';
import { playSound } from './sounds.js';

const $ = (id) => document.getElementById(id);
const api = window.api;
const ASPECT = 16 / 9;
const TILE_GAP = 10;

class PastTile {
  constructor(call, day, todayKey) {
    this.call = call;
    this.day = day;
    this.files = day.files.filter((f) => !f.recording);
    this.totalMs = this.files.reduce((n, f) => n + (f.ms || 0), 0);
    this.idx = 0;
    this.doneMs = 0;
    this.state = 'waiting';

    this.video = el('video', { playsinline: true, preload: 'auto', disablepictureinpicture: true });
    this.video.muted = true;
    this.fill = el('div', { class: 'tile-progress-fill' });
    this.statusText = el('div', { class: 'tile-status', text: 'Waiting to join' });
    this.placeholderText = el('div', { class: 'placeholder-text' });
    // The nameplate (where a call app shows someone's name): what this past self was
    // studying, then the day it was recorded. The subject follows the part that is playing.
    this.subjectText = el('span', { class: 'pill-subject' });
    const name = relativeDay(day.day, todayKey);
    this.who = name === 'Yesterday' ? "Yesterday's you" : `You from ${formatDay(day.day)}`;
    const meta = [formatDay(day.day), this.totalMs ? formatDuration(this.totalMs) : null, ...day.subjects.slice(0, 2)]
      .filter(Boolean)
      .join(' · ');

    this.el = el('div', { class: 'tile past waiting', title: `${name} — ${meta}` },
      this.video,
      el('div', { class: 'tile-placeholder' },
        el('div', { class: 'avatar', text: formatWeekday(day.day) }),
        this.placeholderText),
      this.statusText,
      el('div', { class: 'tile-label' },
        el('span', { class: 'name-pill nameplate' },
          this.subjectText,
          el('span', { class: 'pill-date', text: formatDay(day.day) }))),
      el('div', { class: 'tile-progress' }, this.fill));

    this.video.addEventListener('ended', () => this.onEnded());
    this.video.addEventListener('timeupdate', () => this.updateProgress());
    this.video.addEventListener('error', () => {
      this.el.classList.add('broken');
      this.statusText.textContent = 'Recording unavailable';
    });
    if (this.files.length) this.load(0);
  }

  load(i) {
    this.idx = i;
    this.doneMs = this.files.slice(0, i).reduce((n, f) => n + (f.ms || 0), 0);
    this.video.loop = this.files.length === 1 && this.call.settings.onPastEnd === 'loop';
    this.video.src = this.files[i].url;
    this.subjectText.textContent = this.files[i].subject || '';
    this.updateProgress();
  }

  join() {
    if (this.state !== 'waiting' || !this.files.length) return;
    this.state = 'joined';
    this.el.classList.remove('waiting');
    this.el.classList.add('joined', 'just-joined');
    setTimeout(() => this.el.classList.remove('just-joined'), 1200);
    this.statusText.textContent = '';
    if (this.call.state === 'studying') this.play();
  }

  play() {
    if (this.state === 'joined') this.video.play().catch(() => {});
  }

  pause() {
    if (this.state === 'joined') this.video.pause();
  }

  onEnded() {
    if (this.state !== 'joined') return;
    if (this.idx + 1 < this.files.length) {
      this.load(this.idx + 1);
      this.play();
    } else if (this.call.settings.onPastEnd === 'loop') {
      this.load(0);
      this.play();
    } else {
      this.state = 'left';
      this.el.classList.remove('joined');
      this.el.classList.add('left');
      this.placeholderText.textContent = `Left after ${formatDuration(this.totalMs)}`;
      this.fill.style.width = '100%';
      this.call.onPastSelfLeft(this);
    }
  }

  updateProgress() {
    if (!this.totalMs) return;
    const p = (this.doneMs + (this.video.currentTime || 0) * 1000) / this.totalMs;
    this.fill.style.width = `${Math.min(100, Math.max(0, p * 100)).toFixed(2)}%`;
  }

  destroy() {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.el.remove();
  }
}

export class StudyCall {
  constructor(app) {
    this.app = app;
    this.grid = $('grid');
    this.wrap = $('grid-wrap');
    this.state = 'lobby'; // lobby | studying | break | stopping
    this.visible = false;
    this.stream = null;
    this.cameraError = null;
    this.recorder = null;
    this.sess = null;
    this.writeChain = Promise.resolve();
    this.pastTiles = [];
    this.joinTimers = [];
    this.todayKey = '';
    this.todayBaseMs = 0;
    this.pinned = false;
    this.wasSuspended = false;

    this.buildLiveTile();
    this.wireControls();
    new ResizeObserver(() => this.layout()).observe(this.wrap);

    api.onClosing(async () => {
      try { if (this.sess) await this.end({ silent: true }); } finally { api.closeReady(); }
    });
    api.onSuspend(() => {
      if (this.state === 'studying') {
        this.takeBreak();
        this.wasSuspended = true;
      }
    });
    window.addEventListener('focus', () => {
      if (this.wasSuspended && this.state === 'break') {
        this.wasSuspended = false;
        this.app.toast('Your computer went to sleep, so the session was paused. Resume when you are ready.');
      }
    });
  }

  get settings() {
    return this.app.settings;
  }

  get busy() {
    return !!this.sess;
  }

  // ------------------------------------------------------------------ building

  buildLiveTile() {
    this.liveVideo = el('video', { autoplay: true, playsinline: true, disablepictureinpicture: true });
    this.liveVideo.muted = true;
    this.liveMsg = el('div', { class: 'placeholder-text', text: 'Starting camera…' });
    this.liveMeta = el('span', { class: 'tile-meta', text: 'Live' });
    this.liveTile = el('div', { class: 'tile live no-camera' },
      this.liveVideo,
      el('div', { class: 'tile-placeholder' }, icon('camoff', 28), this.liveMsg),
      el('div', { class: 'rec-badge' }, el('span', { class: 'rec-dot' }), 'REC'),
      el('div', { class: 'tile-label' },
        el('span', { class: 'name-pill you', text: 'You' }),
        this.liveMeta));
    this.liveTile.addEventListener('click', () => {
      if (this.liveTile.classList.contains('no-camera') && !this.stream) this.startCamera();
    });
  }

  wireControls() {
    this.startBtn = $('start-btn');
    this.goalSelect = $('goal-select');
    this.subjectInput = $('subject-input');
    this.startBtn.addEventListener('click', () => this.start());
    this.subjectInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.start(); });
    $('break-btn').addEventListener('click', () => (this.state === 'break' ? this.resume() : this.takeBreak()));
    $('end-btn').addEventListener('click', () => this.end());
    $('pin-btn').addEventListener('click', async () => {
      this.pinned = await api.setAlwaysOnTop(!this.pinned);
      $('pin-btn').classList.toggle('on', this.pinned);
      $('pin-btn').title = this.pinned ? 'Stop keeping window on top' : 'Keep window on top';
    });
    this.goalSelect.addEventListener('change', async () => {
      if (this.goalSelect.value !== 'custom') return;
      const min = await this.app.prompt({
        title: 'Custom session goal',
        label: 'Minutes',
        value: 50,
        min: 5,
        max: 720,
      });
      if (!min) { this.goalSelect.value = '0'; return; }
      let opt = [...this.goalSelect.options].find((o) => o.value === String(min));
      if (!opt) {
        opt = el('option', { value: String(min), text: `${formatDuration(min * 60000)} goal` });
        this.goalSelect.insertBefore(opt, this.goalSelect.lastElementChild);
      }
      this.goalSelect.value = String(min);
    });
  }

  buildPastTiles(days) {
    for (const t of this.pastTiles) t.destroy();
    this.pastTiles = days.map((d) => new PastTile(this, d, this.todayKey));
    this.grid.replaceChildren(this.liveTile, ...this.pastTiles.map((t) => t.el));
    if (!this.pastTiles.length) {
      this.grid.append(el('div', { class: 'tile empty' },
        el('div', { class: 'empty-inner' },
          icon('users', 30),
          el('div', { class: 'empty-title', text: 'No past selves yet' }),
          el('div', { class: 'muted small', text: 'Study today and tomorrow you will have company. Every day you study adds another you to this call.' }))));
    }
    this.layout();
  }

  /** Pick the column count that makes tiles as large as possible (like a video call grid). */
  layout() {
    const tiles = this.grid.children.length;
    if (!tiles) return;
    const W = this.wrap.clientWidth - 24;
    const H = this.wrap.clientHeight - 24;
    if (W <= 0 || H <= 0) return;
    let best = { w: 0, cols: 1 };
    for (let cols = 1; cols <= tiles; cols++) {
      const rows = Math.ceil(tiles / cols);
      const w = Math.min((W - TILE_GAP * (cols - 1)) / cols, ((H - TILE_GAP * (rows - 1)) / rows) * ASPECT);
      if (w > best.w) best = { w, cols };
    }
    const w = Math.floor(best.w);
    this.grid.style.setProperty('--tw', `${w}px`);
    this.grid.style.setProperty('--th', `${Math.floor(w / ASPECT)}px`);
    this.grid.style.width = `${best.cols * w + (best.cols - 1) * TILE_GAP}px`;
    this.grid.classList.toggle('compact', w < 260);
  }

  // ------------------------------------------------------------------ view hooks

  async enter() {
    this.visible = true;
    await this.refresh();
    if (!this.stream) await this.startCamera();
    this.layout();
  }

  leave() {
    this.visible = false;
    if (!this.sess) this.stopCamera(); // turn the camera light off when not studying
  }

  async refresh() {
    const [rec, sessions] = await Promise.all([api.listRecordings(), api.listSessions()]);
    this.todayKey = rec.today;
    this.todayBaseMs = sessions
      .filter((s) => s.status === 'done' && s.day === rec.today)
      .reduce((n, s) => n + s.activeMs, 0);

    const subjects = [];
    for (const s of [...sessions].reverse()) {
      if (s.subject && !subjects.includes(s.subject)) subjects.push(s.subject);
      if (subjects.length >= 15) break;
    }
    $('subject-list').replaceChildren(...subjects.map((s) => el('option', { value: s })));

    if (!this.sess) {
      const past = rec.days.filter((d) => d.day !== rec.today && d.files.length).slice(0, this.settings.keepPast);
      this.buildPastTiles(past);
    }
    this.render();
  }

  // ------------------------------------------------------------------ camera

  async startCamera() {
    if (this.stream) return;
    if (this.openingCamera) return this.openingCamera;
    this.liveMsg.textContent = 'Starting camera…';
    this.openingCamera = (async () => {
      try {
        const stream = await openCamera(this.settings);
        if (!this.visible && !this.sess) { // user left the view while the camera was opening
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.stream = stream;
        this.cameraError = null;
        this.liveVideo.srcObject = stream;
        const track = stream.getVideoTracks()[0];
        track.addEventListener('ended', () => this.onCameraLost(stream));
        this.liveTile.classList.remove('no-camera');
      } catch (err) {
        this.cameraError = cameraErrorMessage(err);
        this.liveTile.classList.add('no-camera');
        this.liveMsg.textContent = `${this.cameraError} Click to retry.`;
      } finally {
        this.openingCamera = null;
        this.render();
      }
    })();
    return this.openingCamera;
  }

  stopCamera() {
    if (!this.stream) return;
    for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.liveVideo.srcObject = null;
    this.liveTile.classList.add('no-camera');
    this.liveMsg.textContent = 'Camera off';
  }

  /** Called after camera-related settings change. */
  async applyCameraSettings() {
    if (this.sess) return false;
    this.stopCamera();
    if (this.visible) await this.startCamera();
    return true;
  }

  onCameraLost(stream) {
    if (stream !== this.stream) return;
    this.stream = null;
    this.liveVideo.srcObject = null;
    this.liveTile.classList.add('no-camera');
    this.liveMsg.textContent = 'Camera disconnected. Click to retry.';
    if (this.state === 'studying') {
      this.takeBreak();
      this.app.toast('Camera disconnected, so you are on a break. Press Resume when it is back.', { kind: 'warn' });
    }
    this.render();
  }

  // ------------------------------------------------------------------ session

  activeMs() {
    const s = this.sess;
    if (!s) return 0;
    let ms = s.spans.reduce((n, [a, b]) => n + (b - a), 0);
    if (s.runStart) ms += Date.now() - s.runStart;
    return ms;
  }

  breakMs() {
    const s = this.sess;
    if (!s) return 0;
    return s.breakMs + (s.breakStart ? Date.now() - s.breakStart : 0);
  }

  stats() {
    const s = this.sess;
    const spans = s.runStart ? [...s.spans, [s.runStart, Date.now()]] : s.spans;
    return {
      activeMs: this.activeMs(),
      breakMs: this.breakMs(),
      breaks: s.breaks,
      spans,
      fileMs: this.activeMs() - s.fileBaseMs,
    };
  }

  async start() {
    if (this.sess || this.starting) return;
    this.starting = true;
    this.render();
    try {
      if (!this.stream) await this.startCamera();
      if (!this.stream) throw new Error(this.cameraError || 'The camera is not available.');
      if (!window.MediaRecorder) throw new Error('Recording is not supported on this system.');

      this.codec = pickCodec(this.settings.codec);
      this.kbps = targetKbps(this.settings, this.codec.key);
      const { width, height } = parseResolution(this.settings.resolution);
      const subject = this.subjectInput.value.trim();
      const goalMin = Number(this.goalSelect.value) || 0;
      const res = await api.recStart({
        subject,
        goalMin,
        mime: this.codec.mime,
        width,
        height,
        fps: this.settings.fps,
        kbps: this.kbps,
      });
      const now = Date.now();
      this.sess = {
        id: res.sessionId,
        day: res.day,
        subject,
        goalMin,
        spans: [],
        runStart: now,
        breakStart: 0,
        breakMs: 0,
        breaks: 0,
        fileBaseMs: 0,
        goalNotified: false,
        dailyNotified: this.todayBaseMs >= this.settings.dailyGoalMin * 60000,
      };
      this.writeChain = Promise.resolve();
      this.createRecorder();
      this.state = 'studying';
      this.app.setRecording(true);
      playSound('start');
      this.joinAll();
      this.tickTimer = setInterval(() => this.tick(), 500);
      this.beatTimer = setInterval(() => {
        if (this.sess) api.recUpdate(this.sess.id, this.stats()).catch(() => {});
      }, 10000);
    } catch (err) {
      this.app.toast(err.message || String(err), { kind: 'error' });
    } finally {
      this.starting = false;
      this.render();
    }
  }

  createRecorder() {
    const opts = { videoBitsPerSecond: this.kbps * 1000 };
    if (this.codec.mime) opts.mimeType = this.codec.mime;
    const { width, height } = parseResolution(this.settings.resolution);
    this.pipeline = new FramePipeline(this.stream.getVideoTracks()[0], { width, height, fps: this.settings.fps });
    const rec = new MediaRecorder(new MediaStream([this.pipeline.track]), opts);
    const id = this.sess.id;
    rec.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      const blob = e.data;
      this.writeChain = this.writeChain
        .then(async () => api.recChunk(id, new Uint8Array(await blob.arrayBuffer())))
        .catch((err) => console.error('saving chunk failed', err));
    };
    rec.onerror = (e) => console.error('recorder error', e.error || e);
    rec.start(5000); // hand data to disk every 5 s so a crash loses almost nothing
    this.recorder = rec;
  }

  /** Stop the recorder and wait until its last chunk has been handed to the main process. */
  async stopRecorder() {
    const rec = this.recorder;
    if (rec && rec.state !== 'inactive') {
      await new Promise((resolve) => {
        rec.addEventListener('stop', resolve, { once: true });
        try { rec.stop(); } catch { resolve(); }
      });
    }
    if (this.pipeline) this.pipeline.stop();
    this.pipeline = null;
    this.recorder = null;
    await this.writeChain;
  }

  joinAll() {
    const n = this.pastTiles.filter((t) => t.files.length).length;
    this.pastTiles.forEach((t, i) => {
      this.joinTimers.push(setTimeout(() => {
        if (!this.sess) return;
        t.join();
        if (i < 6) playSound('join', 0.045);
        this.render();
      }, 700 + i * 650));
    });
    if (n) {
      this.joinTimers.push(setTimeout(() => {
        if (this.sess) this.app.toast(n === 1 ? 'Your past self joined the call.' : `${n} past selves joined the call.`);
      }, 700 + n * 650));
    }
  }

  takeBreak() {
    if (this.state !== 'studying') return;
    const s = this.sess;
    const now = Date.now();
    s.spans.push([s.runStart, now]);
    s.runStart = 0;
    s.breakStart = now;
    s.breaks += 1;
    if (this.recorder && this.recorder.state === 'recording') this.recorder.pause();
    if (this.pipeline) this.pipeline.paused = true;
    this.state = 'break';
    for (const t of this.pastTiles) t.pause();
    playSound('break');
    api.recUpdate(s.id, this.stats()).catch(() => {});
    this.render();
  }

  async resume() {
    if (this.state !== 'break' || this.resuming) return;
    this.resuming = true;
    try {
      const s = this.sess;
      const recorderDead = !this.recorder || this.recorder.state === 'inactive';
      if (!this.stream || recorderDead) {
        if (!this.stream) await this.startCamera();
        if (!this.stream) {
          this.app.toast(this.cameraError || 'The camera is still not available.', { kind: 'error' });
          return;
        }
        // The old recorder stopped with the camera: continue in a new file.
        await this.stopRecorder();
        await api.recNewFile(s.id, { fileMs: this.activeMs() - s.fileBaseMs });
        s.fileBaseMs = this.activeMs();
        this.createRecorder();
      } else {
        if (this.pipeline) this.pipeline.paused = false;
        if (this.recorder.state === 'paused') this.recorder.resume();
      }
      const now = Date.now();
      s.breakMs += now - s.breakStart;
      s.breakStart = 0;
      s.runStart = now;
      this.state = 'studying';
      for (const t of this.pastTiles) t.play();
      playSound('start', 0.05);
    } finally {
      this.resuming = false;
      this.render();
    }
  }

  async end({ silent = false } = {}) {
    if (!this.sess || this.state === 'stopping') return;
    const s = this.sess;
    const now = Date.now();
    if (s.runStart) { s.spans.push([s.runStart, now]); s.runStart = 0; }
    if (s.breakStart) { s.breakMs += now - s.breakStart; s.breakStart = 0; }
    this.state = 'stopping';
    clearInterval(this.tickTimer);
    clearInterval(this.beatTimer);
    this.joinTimers.forEach(clearTimeout);
    this.joinTimers = [];
    this.render();

    await this.stopRecorder();

    const stats = this.stats();
    let result = { kept: false };
    try {
      result = await api.recStop(s.id, stats);
    } catch (err) {
      this.app.toast(`Saving the session failed: ${err.message}`, { kind: 'error' });
    }
    this.sess = null;
    this.state = 'lobby';
    this.app.setRecording(false);
    if (!silent) {
      if (!this.visible) this.stopCamera();
      await this.refresh();
      this.showSummary(stats, result);
      this.app.sessionsChanged();
    }
  }

  onPastSelfLeft(tile) {
    playSound('leave', 0.045);
    this.app.toast(`${tile.who} left after ${formatDuration(tile.totalMs)}. You're still going!`);
    this.render();
  }

  tick() {
    const s = this.sess;
    if (!s) return;
    const active = this.activeMs();
    if (s.goalMin && !s.goalNotified && active >= s.goalMin * 60000) {
      s.goalNotified = true;
      playSound('goal');
      this.app.toast(`Session goal reached: ${formatDuration(s.goalMin * 60000)}. Keep going or end the session.`, { kind: 'good', timeout: 9000 });
    }
    const dailyGoal = this.settings.dailyGoalMin * 60000;
    if (!s.dailyNotified && this.todayBaseMs + active >= dailyGoal) {
      s.dailyNotified = true;
      playSound('goal');
      this.app.toast(`Daily goal reached: ${formatDuration(dailyGoal)} today.`, { kind: 'good', timeout: 9000 });
    }
    this.renderTimers();
  }

  showSummary(stats, result) {
    const goal = this.settings.dailyGoalMin * 60000;
    const todayMs = this.todayBaseMs;
    if (!result.kept) {
      this.app.modal({
        title: 'Session not saved',
        body: el('p', { text: `It was shorter than ${this.settings.minSessionMin} min, so nothing was recorded. You can change this limit in Settings.` }),
        actions: [{ label: 'OK', value: true, kind: 'primary' }],
      });
      return;
    }
    const pct = Math.round((todayMs / goal) * 100);
    this.app.modal({
      title: 'Session saved',
      body: el('div', { class: 'summary' },
        el('div', { class: 'summary-big', text: formatDuration(stats.activeMs) }),
        el('div', { class: 'muted', text: stats.breaks ? `${stats.breaks} break${stats.breaks > 1 ? 's' : ''} · ${formatDuration(stats.breakMs)} resting` : 'No breaks' }),
        el('div', { class: 'summary-row' },
          el('span', { text: 'Today so far' }),
          el('strong', { text: `${formatDuration(todayMs)} · ${pct}% of your ${formatDuration(goal)} goal` })),
        el('p', { class: 'muted small', text: 'Tomorrow, this version of you joins your study call.' })),
      actions: [{ label: 'Done', value: true, kind: 'primary' }],
    });
  }

  // ------------------------------------------------------------------ rendering

  render() {
    const studying = this.state === 'studying';
    const onBreak = this.state === 'break';
    const inSession = !!this.sess;
    const joined = this.pastTiles.filter((t) => t.state === 'joined').length;
    const waiting = this.pastTiles.filter((t) => t.files.length).length;

    $('lobby-controls').hidden = inSession;
    $('session-controls').hidden = !inSession;
    this.startBtn.disabled = !!this.starting || !this.stream;
    const breakBtn = $('break-btn');
    breakBtn.replaceChildren(icon(onBreak ? 'play' : 'coffee'), onBreak ? 'Resume' : 'Break');
    breakBtn.classList.toggle('wide', true);
    breakBtn.classList.toggle('accent', onBreak);
    breakBtn.title = onBreak ? 'Resume studying' : 'Take a break (pauses recording and your past selves)';
    breakBtn.disabled = this.state === 'stopping';
    $('end-btn').disabled = this.state === 'stopping';

    this.wrap.classList.toggle('on-break', onBreak);
    $('break-banner').hidden = !onBreak;
    this.liveTile.classList.toggle('recording', studying);
    this.liveTile.classList.toggle('paused', onBreak);
    this.liveMeta.textContent = inSession ? (this.sess.subject || 'Studying') : 'Live preview';
    this.grid.classList.toggle('mirror', !!this.settings.mirror);

    const dot = $('call-dot');
    dot.className = `status-dot ${studying ? 'rec' : onBreak ? 'paused' : this.stream ? 'ready' : ''}`;
    $('call-timer').hidden = !inSession;

    if (inSession) {
      $('call-name').textContent = onBreak ? 'On a break' : (this.sess.subject || 'Studying');
      $('call-sub').textContent = `${onBreak ? 'Paused' : 'Recording'} · ${joined + 1} in call`;
    } else {
      $('call-name').textContent = 'Study room';
      if (this.cameraError) $('call-sub').textContent = 'Camera unavailable';
      else if (!waiting && this.todayBaseMs > 0) $('call-sub').textContent = 'Your past selves start joining tomorrow';
      else if (!waiting) $('call-sub').textContent = 'Nobody here yet · today\'s session will be your first recording';
      else $('call-sub').textContent = `${waiting} past ${waiting === 1 ? 'self is' : 'selves are'} waiting to join`;
    }
    this.renderTimers();
  }

  renderTimers() {
    const active = this.activeMs();
    if (this.sess) {
      $('call-timer').textContent = formatClock(active, true);
      if (this.state === 'break') $('break-timer').textContent = formatClock(Date.now() - this.sess.breakStart);
    }
    const goal = this.settings.dailyGoalMin * 60000;
    const total = this.todayBaseMs + active;
    $('today-total').textContent = formatDuration(total);
    $('today-goal').textContent = `/ ${formatDuration(goal)}`;
    $('today-meter').style.width = `${Math.min(100, (total / goal) * 100)}%`;
  }
}
