'use strict';
const {
  app, BrowserWindow, ipcMain, session, shell, dialog, powerSaveBlocker, powerMonitor, Menu,
} = require('electron');
const path = require('path');
const { JsonStore, DEFAULT_SETTINGS, sanitizeSettings } = require('./store');
const { Library } = require('./library');

// Data location: an explicit override, the folder next to the portable .exe, or the
// normal per-user app data folder.
if (process.env.STUDY_PAST_ME_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.STUDY_PAST_ME_DATA_DIR));
} else if (process.env.PORTABLE_EXECUTABLE_DIR) {
  app.setPath('userData', path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'StudyWithPastMe-data'));
}

let win = null;
let settingsStore = null;
let library = null;
let sleepBlocker = null;
let quitting = false;
let dayTimer = null;

const getSettings = () => settingsStore.data;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 420,
    minHeight: 340,
    backgroundColor: '#111214',
    title: 'Study With Past Me',
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // keep recording + timers running when minimized
      spellcheck: false,
    },
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  // If the page crashes mid-session, save what was recorded and bring the page back.
  win.webContents.on('render-process-gone', async (_e, details) => {
    console.error('renderer gone:', details.reason);
    if (library.active) {
      try { await library.stop(library.active.session.id, {}); } catch (err) { console.error(err); }
      stopSleepBlock();
    }
    if (win && !win.isDestroyed() && details.reason !== 'clean-exit') win.reload();
  });

  // If a session is being recorded, let the page stop and save it before closing.
  win.on('close', (e) => {
    if (quitting || !library.active) return;
    e.preventDefault();
    win.webContents.send('app:closing');
    setTimeout(() => { quitting = true; if (win && !win.isDestroyed()) win.close(); }, 10000);
  });
  win.on('closed', () => { win = null; });
}

function setupPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    if (permission === 'media') {
      const types = (details && details.mediaTypes) || [];
      return callback(types.length > 0 && types.every((t) => t === 'video'));
    }
    return callback(false);
  });
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'media');
}

function startSleepBlock() {
  if (sleepBlocker === null) sleepBlocker = powerSaveBlocker.start('prevent-display-sleep');
}
function stopSleepBlock() {
  if (sleepBlocker !== null && powerSaveBlocker.isStarted(sleepBlocker)) powerSaveBlocker.stop(sleepBlocker);
  sleepBlocker = null;
}

function registerIpc() {
  ipcMain.handle('app:init', () => ({
    settings: getSettings(),
    defaults: DEFAULT_SETTINGS,
    platform: process.platform,
    version: app.getVersion(),
    dataDir: app.getPath('userData'),
  }));

  ipcMain.handle('settings:set', async (_e, patch) => {
    const before = getSettings();
    settingsStore.data = sanitizeSettings(before, patch);
    // Changing the folder goes through recordings:changeDir, never through a raw patch.
    settingsStore.data.recordingsDir = before.recordingsDir;
    settingsStore.saveNow();
    let deletedDays = [];
    if (before.keepPast !== getSettings().keepPast || before.dayStartHour !== getSettings().dayStartHour) {
      deletedDays = await library.applyRetention();
    }
    return { settings: getSettings(), deletedDays };
  });

  ipcMain.handle('sessions:list', () => library.list());
  ipcMain.handle('recordings:list', () => library.listRecordings());
  ipcMain.handle('recordings:delete', async (_e, day) => {
    await library.deleteDay(String(day));
    return true;
  });
  ipcMain.handle('recordings:openDir', async () => {
    const fs = require('fs');
    fs.mkdirSync(library.recordingsDir, { recursive: true });
    await shell.openPath(library.recordingsDir);
  });
  ipcMain.handle('recordings:changeDir', async () => {
    if (library.active) throw new Error('Finish the current session before moving recordings.');
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose where recordings are stored',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    // Always use a dedicated sub-folder so retention can never touch the user's own files.
    const target = path.join(res.filePaths[0], 'Study With Past Me recordings');
    await library.moveRecordings(target);
    settingsStore.data.recordingsDir = target;
    settingsStore.saveNow();
    return getSettings();
  });
  ipcMain.handle('recordings:resetDir', async () => {
    if (library.active) throw new Error('Finish the current session before moving recordings.');
    const target = path.join(app.getPath('userData'), 'recordings');
    await library.moveRecordings(target);
    settingsStore.data.recordingsDir = '';
    settingsStore.saveNow();
    return getSettings();
  });

  ipcMain.handle('rec:start', async (_e, meta) => {
    await library.applyRetention();
    const res = await library.start(meta || {});
    startSleepBlock();
    return res;
  });
  ipcMain.handle('rec:chunk', (_e, id, data) => library.chunk(id, data));
  ipcMain.handle('rec:update', (_e, id, stats) => library.update(id, stats));
  ipcMain.handle('rec:newFile', (_e, id, stats) => library.newFile(id, stats));
  ipcMain.handle('rec:stop', async (_e, id, stats) => {
    const res = await library.stop(id, stats);
    stopSleepBlock();
    return res;
  });

  ipcMain.handle('window:setAlwaysOnTop', (_e, on) => {
    if (win) win.setAlwaysOnTop(!!on, 'floating');
    return !!on;
  });
  ipcMain.handle('app:closeReady', () => {
    quitting = true;
    if (win && !win.isDestroyed()) win.close();
  });
}

async function boot() {
  const dataDir = app.getPath('userData');
  settingsStore = new JsonStore(path.join(dataDir, 'settings.json'), () => ({ ...DEFAULT_SETTINGS }));
  settingsStore.data = sanitizeSettings(settingsStore.data, settingsStore.data);
  library = new Library({ dataDir, getSettings });

  await library.recoverInterrupted();
  await library.applyRetention();

  // Apply retention when a new study day starts while the app stays open.
  let lastDay = library.today();
  dayTimer = setInterval(async () => {
    const d = library.today();
    if (d !== lastDay) {
      lastDay = d;
      await library.applyRetention();
      if (win) win.webContents.send('app:dayChanged', d);
    }
  }, 60 * 1000);

  Menu.setApplicationMenu(null);
  setupPermissions();
  registerIpc();
  createWindow();

  powerMonitor.on('suspend', () => { if (win) win.webContents.send('power:suspend'); });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(boot);
  app.on('window-all-closed', () => {
    clearInterval(dayTimer);
    stopSleepBlock();
    if (settingsStore) settingsStore.saveNow();
    if (library) library.sessions.saveNow();
    app.quit();
  });
}
