'use strict';
// Builds a demo data folder for the README screenshots:
//   data/            settings, ~4 months of sessions, and recordings of the last 5 study days
//   camera.y4m       today's "you", used as a fake webcam
// The person in every video is the same illustrated student (see character.js).
//
//   npx electron scripts/demo/make-demo.js [outDir]     (needs ffmpeg on PATH)

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { frameSVG, SCENES, mulberry32 } = require('./character');
const { SvgRenderer } = require('./render');

const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'study-with-past-me-demo'));
const DATA = path.join(OUT, 'data');
const FRAMES = path.join(OUT, 'frames');
const FPS = 10;
const LOOP_FRAMES = 60; // a 6 s animation loop
const VIDEO = { width: 960, height: 540 };
const DAY_START_HOUR = 4;

app.setPath('userData', path.join(OUT, 'electron'));

const pad = (n) => String(n).padStart(2, '0');

function dayKey(ts, startHour = DAY_START_HOUR) {
  const d = new Date(ts - startHour * 3600 * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n, 12);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function at(key, hour) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, Math.floor(hour), Math.round((hour % 1) * 60)).getTime();
}

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
}

// ------------------------------------------------------------------ sessions

function makeSession(rnd, day, startTs, plan, subject) {
  const d = new Date(startTs);
  const id = `${day}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${Math.floor(rnd() * 1e6).toString(36).padStart(4, '0').slice(0, 4)}`;
  let t = startTs;
  let breakMs = 0;
  const spans = [];
  plan.forEach((min, i) => {
    if (i) {
      const b = (5 + Math.floor(rnd() * 11)) * 60000;
      t += b;
      breakMs += b;
    }
    spans.push([t, t + min * 60000]);
    t += min * 60000;
  });
  return {
    id,
    day,
    startedAt: startTs,
    endedAt: t,
    updatedAt: t,
    activeMs: plan.reduce((n, m) => n + m * 60000, 0),
    breakMs,
    breaks: plan.length - 1,
    spans,
    subject,
    goalMin: [0, 0, 45, 60, 90, 120][Math.floor(rnd() * 6)],
    video: { mime: 'video/webm;codecs=av01', width: 426, height: 240, fps: FPS, kbps: 41 },
    files: [],
    status: 'done',
  };
}

function history(today) {
  const rnd = mulberry32(20261204);
  const recent = ['Linear Algebra', 'Calculus II', 'Organic Chemistry', 'Data Structures', 'Japanese N4 vocab', 'History essay'];
  const older = ['Statistics', 'Calculus II', 'Organic Chemistry', 'Japanese N4 vocab', 'Physics', 'Linear Algebra'];
  const sessions = [];
  for (let ago = 330; ago >= 6; ago--) {
    const day = addDays(today, -ago);
    const dow = new Date(at(day, 12)).getDay();
    const weekend = dow === 0 || dow === 6;
    const streak = ago <= 17; // a current streak running into the recorded days
    if (ago === 18) continue;
    const summer = ago > 120 && ago < 160; // a quieter stretch over the break
    if (!streak && rnd() > (summer ? 0.25 : weekend ? 0.45 : 0.74)) continue;
    const n = rnd() < 0.5 ? 1 : rnd() < 0.7 ? 2 : 3;
    const slots = [[8.3, 2], [13.4, 3], [19.4, 2.5]].sort(() => rnd() - 0.5).slice(0, n).sort((a, b) => a[0] - b[0]);
    for (const [h, spread] of slots) {
      const start = at(day, h + rnd() * spread);
      const runs = 1 + Math.floor(rnd() * 3);
      const plan = Array.from({ length: runs }, () => 20 + Math.floor(rnd() * 41));
      const pool = ago > 100 ? older : recent;
      const subject = rnd() < 0.08 ? '' : pool[Math.floor(rnd() * pool.length)];
      sessions.push(makeSession(rnd, day, start, plan, subject));
    }
  }
  return { rnd, sessions };
}

// ------------------------------------------------------------------ main

async function main() {
  for (const p of [DATA, FRAMES, path.join(OUT, 'camera.y4m')]) fs.rmSync(p, { recursive: true, force: true });
  fs.mkdirSync(path.join(DATA, 'recordings'), { recursive: true });

  const today = dayKey(Date.now());
  const { rnd, sessions } = history(today);

  const renderer = new SvgRenderer(VIDEO.width, VIDEO.height);
  await renderer.open();
  for (const scene of SCENES) {
    const dir = path.join(FRAMES, scene.key);
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < LOOP_FRAMES; i++) {
      await renderer.toPng(frameSVG(scene, i / LOOP_FRAMES), path.join(dir, `f${String(i).padStart(3, '0')}.png`));
    }
    console.log(`rendered ${scene.key}`);
  }
  renderer.close();

  for (const scene of SCENES) {
    const frames = path.join(FRAMES, scene.key, 'f%03d.png');
    if (scene.daysAgo === 0) {
      // Today's "you" is the fake webcam.
      ffmpeg(['-framerate', String(FPS), '-i', frames, '-pix_fmt', 'yuv420p', '-f', 'yuv4mpegpipe', path.join(OUT, 'camera.y4m')]);
      continue;
    }
    const loop = path.join(FRAMES, `${scene.key}.webm`);
    ffmpeg(['-framerate', String(FPS), '-i', frames, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '42', '-row-mt', '1',
      '-deadline', 'good', '-cpu-used', '4', '-g', String(LOOP_FRAMES), '-pix_fmt', 'yuv420p', loop]);

    // One recorded session that day, as long as the session itself (breaks are not recorded).
    const day = addDays(today, -scene.daysAgo);
    const s = makeSession(rnd, day, at(day, scene.startHour), scene.plan, scene.subject);
    const rel = `${day}/${s.id}_1.webm`;
    const abs = path.join(DATA, 'recordings', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    ffmpeg(['-stream_loop', '-1', '-i', loop, '-t', String(s.activeMs / 1000), '-c', 'copy', abs]);
    s.files = [{ path: rel, ms: s.activeMs, bytes: fs.statSync(abs).size }];
    sessions.push(s);
    console.log(`recorded ${day} ${scene.subject} (${Math.round(s.activeMs / 60000)} min)`);
  }

  for (const s of sessions) if (!s.files.length) s.recordingDeleted = true;
  sessions.sort((a, b) => a.startedAt - b.startedAt);
  fs.writeFileSync(path.join(DATA, 'sessions.json'), JSON.stringify({ version: 1, sessions }, null, 1));
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({
    cameraId: '',
    resolution: '426x240',
    fps: FPS,
    quality: 'low',
    codec: 'auto',
    keepPast: 5,
    onPastEnd: 'loop',
    mirror: false,
    sounds: false,
    dayStartHour: DAY_START_HOUR,
    dailyGoalMin: 120,
    minSessionMin: 1,
    recordingsDir: '',
  }, null, 1));
  console.log(`demo data ready in ${OUT}`);
}

app.whenReady().then(main).then(() => app.quit(), (err) => {
  console.error(err);
  app.exit(1);
});
