'use strict';
// Opens the real app on the demo data from make-demo.js, with today's demo video as a
// fake webcam, and saves the README screenshots to docs/screenshots/.
//
//   npx electron scripts/demo/screenshots.js [demoDir]

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEMO = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'study-with-past-me-demo'));
const OUT = path.join(__dirname, '..', '..', 'docs', 'screenshots');
const WIDTH = 1280;
// The recordings folder is shown as its default location rather than the demo folder.
const SHOWN_DIR = String.raw`C:\Users\you\AppData\Roaming\Study With Past Me\recordings`;
const STUDIED_MIN = 41.6; // how far into the session the study-room shot is taken

process.env.STUDY_PAST_ME_DATA_DIR = path.join(DEMO, 'data');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-video-capture', path.join(DEMO, 'camera.y4m'));
app.commandLine.appendSwitch('force-device-scale-factor', '2');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
require('../../src/main/main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', () => {
    run(win).then(() => app.quit(), (err) => {
      console.error(err);
      app.exit(1);
    });
  });
});

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(code);
  const waitFor = async (expr, timeout = 20000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await js(expr)) return;
      await sleep(150);
    }
    throw new Error(`timed out waiting for ${expr}`);
  };
  const shot = async (name, height) => {
    win.setContentSize(WIDTH, height);
    await sleep(700);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log(`saved ${name}`, img.getSize());
  };

  fs.mkdirSync(OUT, { recursive: true });
  win.setContentSize(WIDTH, 700);
  await waitFor(`!!document.querySelector('.tile.live:not(.no-camera)') && document.querySelectorAll('.tile.past').length === 5`);
  await waitFor(`[...document.querySelectorAll('.tile video')].every((v) => v.readyState >= 2)`);
  await sleep(800);

  // Start a session, then move the clock forward so the timer, today's total and the
  // past selves' progress all show the same point in the session.
  await js(`(() => {
    document.getElementById('subject-input').value = 'Linear Algebra';
    document.getElementById('goal-select').value = '90';
    document.getElementById('start-btn').click();
  })()`);
  await waitFor(`document.querySelectorAll('.tile.past.joined').length === 5`);
  await sleep(1500);
  await js(`(() => {
    const offset = ${STUDIED_MIN * 60000};
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + offset;
    for (const v of document.querySelectorAll('.tile.past video')) v.currentTime += offset / 1000;
  })()`);
  await waitFor(`!document.querySelector('.toast')`, 15000);
  await sleep(1200);
  await shot('study-room.png', 700);

  // End the session (it is saved as today's), then the other pages.
  await js(`document.getElementById('end-btn').click()`);
  await waitFor(`document.getElementById('modal').open`);
  await js(`document.getElementById('modal').close()`);

  await js(`document.querySelector('.rail-btn[data-view="dashboard"]').click()`);
  await sleep(1500);
  await shot('dashboard.png', 1032);

  await js(`document.querySelector('.rail-btn[data-view="recordings"]').click()`);
  await sleep(500);
  // Thumbnails only preload metadata, so a first frame may never be reported: don't insist.
  await waitFor(`[...document.querySelectorAll('.rec-thumb video')].every((v) => v.readyState >= 2)`, 6000).catch(() => {});
  await sleep(1500);
  await js(`document.querySelector('#recordings .path').textContent = ${JSON.stringify(SHOWN_DIR)}`);
  await shot('recordings.png', 860);
}
