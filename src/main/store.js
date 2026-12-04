'use strict';
const fs = require('fs');
const path = require('path');

/** A JSON file kept in memory, written atomically (tmp file + rename). */
class JsonStore {
  constructor(file, fallback) {
    this.file = file;
    this.timer = null;
    this.data = this.load(fallback);
  }

  load(fallback) {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') {
        // Keep the unreadable file for inspection rather than overwriting it.
        try { fs.renameSync(this.file, `${this.file}.corrupt-${Date.now()}`); } catch { /* ignore */ }
      }
      return typeof fallback === 'function' ? fallback() : fallback;
    }
  }

  saveNow() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  saveSoon(delayMs = 10000) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      try { this.saveNow(); } catch (err) { console.error('save failed', err); }
    }, delayMs);
  }
}

const RESOLUTIONS = ['256x144', '426x240', '640x360', '854x480', '1280x720', '320x240', '640x480'];
const FRAME_RATES = [5, 8, 10, 12, 15, 20, 24, 30];
const QUALITIES = ['tiny', 'low', 'medium', 'high'];
const CODECS = ['auto', 'av1', 'vp9', 'vp8'];
const PAST_END = ['loop', 'leave'];

const DEFAULT_SETTINGS = {
  cameraId: '',
  resolution: '426x240',
  fps: 10,
  quality: 'low',
  codec: 'auto',
  keepPast: 5,
  onPastEnd: 'loop',
  mirror: true,
  sounds: true,
  dayStartHour: 4,
  dailyGoalMin: 120,
  minSessionMin: 1,
  recordingsDir: '',
};

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Merge a patch into settings, dropping anything invalid. */
function sanitizeSettings(base, patch = {}) {
  const s = { ...DEFAULT_SETTINGS, ...base };
  const p = patch || {};
  if (typeof p.cameraId === 'string') s.cameraId = p.cameraId.slice(0, 512);
  if (RESOLUTIONS.includes(p.resolution)) s.resolution = p.resolution;
  if (FRAME_RATES.includes(Number(p.fps))) s.fps = Number(p.fps);
  if (QUALITIES.includes(p.quality)) s.quality = p.quality;
  if (CODECS.includes(p.codec)) s.codec = p.codec;
  if (p.keepPast !== undefined) s.keepPast = clampInt(p.keepPast, 1, 60, s.keepPast);
  if (PAST_END.includes(p.onPastEnd)) s.onPastEnd = p.onPastEnd;
  if (typeof p.mirror === 'boolean') s.mirror = p.mirror;
  if (typeof p.sounds === 'boolean') s.sounds = p.sounds;
  if (p.dayStartHour !== undefined) s.dayStartHour = clampInt(p.dayStartHour, 0, 23, s.dayStartHour);
  if (p.dailyGoalMin !== undefined) s.dailyGoalMin = clampInt(p.dailyGoalMin, 5, 24 * 60, s.dailyGoalMin);
  if (p.minSessionMin !== undefined) s.minSessionMin = clampInt(p.minSessionMin, 0, 120, s.minSessionMin);
  if (typeof p.recordingsDir === 'string') s.recordingsDir = p.recordingsDir;
  // Drop unknown keys.
  for (const k of Object.keys(s)) if (!(k in DEFAULT_SETTINGS)) delete s[k];
  return s;
}

module.exports = { JsonStore, DEFAULT_SETTINGS, sanitizeSettings };
