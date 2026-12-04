'use strict';
// Owns everything on disk: the session log (kept forever, it feeds the dashboard)
// and the video files (only the most recent `keepPast` study days are kept).
//
// Layout:  <recordingsDir>/<YYYY-MM-DD>/<sessionId>_<n>.webm
// A "day" is a study day that starts at settings.dayStartHour, so a night-owl
// session at 1 AM still counts for the previous day.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { JsonStore } = require('./store');
const { setWebmDuration } = require('./webm');

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');

function dayKey(ts, startHour) {
  const d = new Date(ts - startHour * 3600 * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isVideoFile(name) {
  return name.endsWith('.webm');
}

class Library {
  constructor({ dataDir, getSettings }) {
    this.dataDir = dataDir;
    this.getSettings = getSettings;
    this.sessions = new JsonStore(path.join(dataDir, 'sessions.json'), () => ({ version: 1, sessions: [] }));
    if (!Array.isArray(this.sessions.data.sessions)) this.sessions.data = { version: 1, sessions: [] };
    this.active = null; // { session, file, handle, queue }
  }

  get recordingsDir() {
    const custom = this.getSettings().recordingsDir;
    return custom || path.join(this.dataDir, 'recordings');
  }

  today() {
    return dayKey(Date.now(), this.getSettings().dayStartHour);
  }

  list() {
    return this.sessions.data.sessions;
  }

  findSession(id) {
    return this.list().find((s) => s.id === id);
  }

  // ---------------------------------------------------------------- recording

  async start(meta) {
    if (this.active) throw new Error('A session is already being recorded.');
    const now = Date.now();
    const day = dayKey(now, this.getSettings().dayStartHour);
    const d = new Date(now);
    const id = `${day}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${Math.random().toString(36).slice(2, 6)}`;
    const session = {
      id,
      day,
      startedAt: now,
      endedAt: now,
      updatedAt: now,
      activeMs: 0,
      breakMs: 0,
      breaks: 0,
      spans: [],
      subject: String(meta.subject || '').trim().slice(0, 80),
      goalMin: Number(meta.goalMin) || 0,
      video: {
        mime: String(meta.mime || ''),
        width: Number(meta.width) || 0,
        height: Number(meta.height) || 0,
        fps: Number(meta.fps) || 0,
        kbps: Number(meta.kbps) || 0,
      },
      files: [],
      status: 'recording',
    };
    this.list().push(session);
    this.active = { session, file: null, handle: null, queue: Promise.resolve() };
    await this.openNextFile();
    this.sessions.saveNow();
    return { sessionId: id, day };
  }

  async openNextFile() {
    const a = this.active;
    const n = a.session.files.length + 1;
    const rel = `${a.session.day}/${a.session.id}_${n}.webm`;
    const abs = path.join(this.recordingsDir, rel);
    await fs.promises.mkdir(path.dirname(abs), { recursive: true });
    a.handle = await fs.promises.open(abs, 'a');
    a.file = { path: rel, ms: 0, bytes: 0 };
    a.session.files.push(a.file);
  }

  async closeCurrentFile() {
    const a = this.active;
    if (!a || !a.handle) return;
    await a.queue;
    await a.handle.close();
    a.handle = null;
    const abs = path.join(this.recordingsDir, a.file.path);
    try {
      const st = await fs.promises.stat(abs);
      a.file.bytes = st.size;
      if (st.size === 0) {
        await fs.promises.unlink(abs);
        a.session.files = a.session.files.filter((f) => f !== a.file);
      } else {
        await setWebmDuration(abs, a.file.ms).catch(() => false);
      }
    } catch { /* file vanished; nothing to fix */ }
  }

  chunk(id, data) {
    const a = this.active;
    if (!a || a.session.id !== id || !a.handle) return false;
    const buf = Buffer.from(data);
    const handle = a.handle;
    const file = a.file;
    a.queue = a.queue.then(async () => {
      await handle.write(buf);
      file.bytes += buf.length;
    }).catch((err) => console.error('chunk write failed', err));
    return true;
  }

  update(id, stats) {
    const a = this.active;
    if (!a || a.session.id !== id) return;
    this.applyStats(a.session, stats);
    if (stats && Number.isFinite(stats.fileMs)) a.file.ms = Math.max(0, stats.fileMs);
    this.sessions.saveSoon(15000);
  }

  applyStats(session, stats = {}) {
    const now = Date.now();
    if (Number.isFinite(stats.activeMs)) session.activeMs = Math.max(0, Math.round(stats.activeMs));
    if (Number.isFinite(stats.breakMs)) session.breakMs = Math.max(0, Math.round(stats.breakMs));
    if (Number.isFinite(stats.breaks)) session.breaks = Math.max(0, Math.round(stats.breaks));
    if (Array.isArray(stats.spans)) {
      session.spans = stats.spans
        .filter((s) => Array.isArray(s) && s.length === 2 && Number.isFinite(s[0]) && Number.isFinite(s[1]))
        .slice(0, 500)
        .map(([a, b]) => [Math.round(a), Math.round(b)]);
    }
    session.updatedAt = now;
    session.endedAt = now;
  }

  async newFile(id, stats) {
    const a = this.active;
    if (!a || a.session.id !== id) return false;
    if (stats && Number.isFinite(stats.fileMs)) a.file.ms = stats.fileMs;
    await this.closeCurrentFile();
    await this.openNextFile();
    return true;
  }

  async stop(id, stats) {
    const a = this.active;
    if (!a || a.session.id !== id) return { kept: false };
    this.applyStats(a.session, stats);
    if (stats && Number.isFinite(stats.fileMs)) a.file.ms = stats.fileMs;
    await this.closeCurrentFile();
    this.active = null;
    return this.finalize(a.session);
  }

  async finalize(session) {
    session.status = 'done';
    const minMs = this.getSettings().minSessionMin * 60 * 1000;
    if (session.activeMs < minMs || session.activeMs <= 0) {
      for (const f of session.files) await this.removeVideo(f.path);
      await this.removeDayDirIfEmpty(session.day);
      this.sessions.data.sessions = this.list().filter((s) => s !== session);
      this.sessions.saveNow();
      return { kept: false, session };
    }
    this.sessions.saveNow();
    return { kept: true, session };
  }

  /** Sessions left in "recording" state by a crash or power loss are closed here. */
  async recoverInterrupted() {
    for (const s of this.list().filter((x) => x.status === 'recording')) {
      for (const f of s.files) {
        const abs = path.join(this.recordingsDir, f.path);
        try {
          const st = await fs.promises.stat(abs);
          f.bytes = st.size;
          if (!f.ms) f.ms = s.activeMs / Math.max(1, s.files.length);
          await setWebmDuration(abs, f.ms).catch(() => false);
        } catch { /* missing file */ }
      }
      s.endedAt = s.updatedAt || s.startedAt;
      s.recovered = true;
      await this.finalize(s);
    }
  }

  // ---------------------------------------------------------------- retention

  dayDirs() {
    let entries = [];
    try {
      entries = fs.readdirSync(this.recordingsDir, { withFileTypes: true });
    } catch { return []; }
    return entries
      .filter((e) => e.isDirectory() && DAY_RE.test(e.name))
      .map((e) => e.name)
      .filter((d) => {
        try { return fs.readdirSync(path.join(this.recordingsDir, d)).some(isVideoFile); } catch { return false; }
      });
  }

  /** Keep today + the newest `keepPast` earlier study days; delete the rest. */
  async applyRetention() {
    const today = this.today();
    const activeDay = this.active && this.active.session.day;
    const past = this.dayDirs()
      .filter((d) => d !== today && d !== activeDay)
      .sort()
      .reverse();
    const remove = past.slice(this.getSettings().keepPast);
    for (const day of remove) await this.deleteDay(day, { force: true });
    return remove;
  }

  async deleteDay(day, { force = false } = {}) {
    if (!DAY_RE.test(day)) throw new Error('Bad day');
    if (this.active && this.active.session.day === day && !force) {
      throw new Error("Can't delete the day that is being recorded right now.");
    }
    const dir = path.join(this.recordingsDir, day);
    let names = [];
    try { names = await fs.promises.readdir(dir); } catch { /* already gone */ }
    const activeFile = this.active && this.active.file && this.active.file.path;
    for (const name of names) {
      const rel = `${day}/${name}`;
      if (rel === activeFile) continue;
      if (isVideoFile(name) || name.endsWith('.patching')) await this.removeVideo(rel);
    }
    await this.removeDayDirIfEmpty(day);
    let changed = false;
    for (const s of this.list()) {
      if (s.day === day && s.files.length && !(this.active && this.active.session === s)) {
        s.recordingDeleted = true;
        s.files = [];
        changed = true;
      }
    }
    if (changed) this.sessions.saveNow();
  }

  async removeVideo(rel) {
    try { await fs.promises.unlink(path.join(this.recordingsDir, rel)); } catch { /* ignore */ }
  }

  async removeDayDirIfEmpty(day) {
    try { await fs.promises.rmdir(path.join(this.recordingsDir, day)); } catch { /* not empty / missing */ }
  }

  // ---------------------------------------------------------------- listing

  listRecordings() {
    const today = this.today();
    const byPath = new Map();
    for (const s of this.list()) for (const f of s.files) byPath.set(f.path, { s, f });

    let totalBytes = 0;
    const days = [];
    for (const day of this.dayDirs()) {
      const dir = path.join(this.recordingsDir, day);
      const names = fs.readdirSync(dir).filter(isVideoFile).sort();
      const files = [];
      const subjects = new Set();
      for (const name of names) {
        const rel = `${day}/${name}`;
        let size = 0;
        try { size = fs.statSync(path.join(dir, name)).size; } catch { continue; }
        const hit = byPath.get(rel);
        const recording = !!(this.active && this.active.file && this.active.file.path === rel);
        if (hit && hit.s.subject) subjects.add(hit.s.subject);
        files.push({
          name,
          url: pathToFileURL(path.join(dir, name)).href,
          bytes: size,
          ms: hit ? hit.f.ms || 0 : 0,
          startedAt: hit ? hit.s.startedAt : 0,
          subject: hit ? hit.s.subject || '' : '',
          recording,
        });
        totalBytes += size;
      }
      files.sort((x, y) => (x.startedAt - y.startedAt) || x.name.localeCompare(y.name));
      days.push({
        day,
        isToday: day === today,
        bytes: files.reduce((n, f) => n + f.bytes, 0),
        ms: files.reduce((n, f) => n + f.ms, 0),
        files,
        subjects: [...subjects],
      });
    }
    days.sort((a, b) => (a.day < b.day ? 1 : -1));
    return { dir: this.recordingsDir, today, totalBytes, days };
  }

  // ---------------------------------------------------------------- moving

  /** Move every recording into `newDir`. Caller updates settings afterwards. */
  async moveRecordings(newDir) {
    if (this.active) throw new Error('Finish the current session before moving recordings.');
    const oldDir = this.recordingsDir;
    if (path.resolve(oldDir) === path.resolve(newDir)) return;
    await fs.promises.mkdir(newDir, { recursive: true });
    for (const day of this.dayDirs()) {
      const from = path.join(oldDir, day);
      const to = path.join(newDir, day);
      await fs.promises.mkdir(to, { recursive: true });
      for (const name of (await fs.promises.readdir(from)).filter(isVideoFile)) {
        const src = path.join(from, name);
        const dst = path.join(to, name);
        try {
          await fs.promises.rename(src, dst);
        } catch (err) {
          if (err.code !== 'EXDEV') throw err;
          await fs.promises.copyFile(src, dst);
          await fs.promises.unlink(src);
        }
      }
      try { await fs.promises.rmdir(from); } catch { /* not empty */ }
    }
  }
}

module.exports = { Library, dayKey };
