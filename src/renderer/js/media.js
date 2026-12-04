// Camera + encoder choices. Everything here is about keeping files small.

const CODEC_MIMES = {
  av1: ['video/webm;codecs=av01', 'video/webm;codecs=av1'],
  vp9: ['video/webm;codecs=vp9'],
  vp8: ['video/webm;codecs=vp8', 'video/webm'],
};

export const CODEC_LABELS = {
  auto: 'Auto (smallest available)',
  av1: 'AV1 (smallest files)',
  vp9: 'VP9 (small, lighter on CPU)',
  vp8: 'VP8 (most compatible, larger)',
};

/** Bits per pixel per frame for each quality preset (tuned for a mostly-still webcam). */
const BPP = { tiny: 0.02, low: 0.04, medium: 0.07, high: 0.12 };

export const QUALITY_LABELS = {
  tiny: 'Tiny',
  low: 'Low (recommended)',
  medium: 'Medium',
  high: 'High',
};

export const RESOLUTION_LABELS = {
  '256x144': '144p · 256×144',
  '426x240': '240p · 426×240',
  '640x360': '360p · 640×360',
  '854x480': '480p · 854×480',
  '1280x720': '720p · 1280×720',
  '320x240': '4:3 · 320×240',
  '640x480': '4:3 · 640×480',
};

export const FRAME_RATES = [5, 8, 10, 12, 15, 20, 24, 30];

export function supportedCodecs() {
  const out = {};
  for (const [key, mimes] of Object.entries(CODEC_MIMES)) {
    out[key] = mimes.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || null;
  }
  return out;
}

/** Returns { key, mime } for the codec setting, falling back to the smallest one available. */
export function pickCodec(pref) {
  const sup = supportedCodecs();
  if (pref !== 'auto' && sup[pref]) return { key: pref, mime: sup[pref] };
  for (const key of ['av1', 'vp9', 'vp8']) if (sup[key]) return { key, mime: sup[key] };
  return { key: 'default', mime: '' };
}

export function parseResolution(res) {
  const [w, h] = String(res).split('x').map(Number);
  return { width: w || 426, height: h || 240 };
}

export function targetKbps(settings, codecKey) {
  const { width, height } = parseResolution(settings.resolution);
  let kbps = (width * height * settings.fps * (BPP[settings.quality] || BPP.low)) / 1000;
  if (codecKey === 'vp8' || codecKey === 'default') kbps *= 1.6;
  return Math.max(32, Math.round(kbps));
}

export function mbPerHour(kbps) {
  return (kbps * 3600) / 8 / 1000;
}

export async function openCamera(settings) {
  const { width, height } = parseResolution(settings.resolution);
  const video = {
    width: { ideal: width },
    height: { ideal: height },
    frameRate: { ideal: settings.fps, max: settings.fps },
    resizeMode: 'crop-and-scale',
  };
  if (settings.cameraId) video.deviceId = { exact: settings.cameraId };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video });
  } catch (err) {
    // The saved camera may have been unplugged: fall back to any camera.
    if (settings.cameraId && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
      delete video.deviceId;
      return navigator.mediaDevices.getUserMedia({ audio: false, video });
    }
    throw err;
  }
}

/**
 * Chromium's MediaRecorder encodes the camera's native frame size and ignores the
 * downscale requested through constraints. This pipeline crops + scales every frame
 * to exactly width×height and drops frames down to `fps`, so the file really is small.
 * It is driven by camera frames (not timers), so it keeps running while minimized.
 */
export class FramePipeline {
  constructor(sourceTrack, { width, height, fps }) {
    this.source = sourceTrack;
    this.width = width;
    this.height = height;
    this.interval = 1e6 / fps; // µs, VideoFrame timestamps are in µs
    this.paused = false;
    this.stopped = false;
    if (typeof MediaStreamTrackProcessor !== 'function' || typeof MediaStreamTrackGenerator !== 'function') {
      this.track = sourceTrack; // fallback: record the camera track as-is
      this.passthrough = true;
      return;
    }
    this.processor = new MediaStreamTrackProcessor({ track: sourceTrack });
    this.generator = new MediaStreamTrackGenerator({ kind: 'video' });
    this.track = this.generator;
    this.run();
  }

  async run() {
    const reader = this.processor.readable.getReader();
    const writer = this.generator.writable.getWriter();
    this.reader = reader;
    const W = this.width;
    const H = this.height;
    let nextDue = -Infinity;
    try {
      for (;;) {
        const { value: frame, done } = await reader.read();
        if (done || this.stopped) { if (frame) frame.close(); break; }
        const t = frame.timestamp;
        // Keep a frame when it is (nearly) due; tolerate camera timing jitter.
        if (this.paused || t < nextDue - this.interval * 0.45) { frame.close(); continue; }
        nextDue = Math.max(nextDue + this.interval, t + this.interval * 0.55);
        const w = frame.displayWidth;
        const h = frame.displayHeight;
        let sw = w;
        let sh = h;
        if (w / h > W / H) sw = Math.round(h * (W / H)); else sh = Math.round(w / (W / H));
        let bmp;
        try {
          bmp = await createImageBitmap(frame, Math.round((w - sw) / 2), Math.round((h - sh) / 2), sw, sh,
            { resizeWidth: W, resizeHeight: H, resizeQuality: 'medium' });
        } finally {
          frame.close();
        }
        const out = new VideoFrame(bmp, { timestamp: t });
        bmp.close();
        try { await writer.write(out); } finally { out.close(); }
      }
    } catch (err) {
      if (!this.stopped) console.error('frame pipeline stopped', err);
    } finally {
      try { await writer.close(); } catch { /* already closed */ }
    }
  }

  stop() {
    if (this.passthrough || this.stopped) return;
    this.stopped = true;
    try { this.reader && this.reader.cancel(); } catch { /* ignore */ }
    try { this.generator.stop(); } catch { /* ignore */ }
  }
}

export async function listCameras() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  } catch {
    return [];
  }
}

export function cameraErrorMessage(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
      return 'Camera access was blocked. On Windows, check Settings › Privacy & security › Camera and allow desktop apps.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found. Plug one in, then pick it in Settings.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is busy. Close other apps that use it (video calls, OBS) and try again.';
    default:
      return `Could not open the camera${err && err.message ? `: ${err.message}` : '.'}`;
  }
}
