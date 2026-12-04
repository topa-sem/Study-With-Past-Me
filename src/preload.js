'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
  init: () => invoke('app:init'),
  setSettings: (patch) => invoke('settings:set', patch),
  listSessions: () => invoke('sessions:list'),
  listRecordings: () => invoke('recordings:list'),
  deleteRecording: (day) => invoke('recordings:delete', day),
  openRecordingsDir: () => invoke('recordings:openDir'),
  changeRecordingsDir: () => invoke('recordings:changeDir'),
  resetRecordingsDir: () => invoke('recordings:resetDir'),

  recStart: (meta) => invoke('rec:start', meta),
  recChunk: (id, data) => invoke('rec:chunk', id, data),
  recUpdate: (id, stats) => invoke('rec:update', id, stats),
  recNewFile: (id, stats) => invoke('rec:newFile', id, stats),
  recStop: (id, stats) => invoke('rec:stop', id, stats),

  setAlwaysOnTop: (on) => invoke('window:setAlwaysOnTop', on),
  closeReady: () => invoke('app:closeReady'),

  onClosing: (cb) => ipcRenderer.on('app:closing', () => cb()),
  onSuspend: (cb) => ipcRenderer.on('power:suspend', () => cb()),
  onDayChanged: (cb) => ipcRenderer.on('app:dayChanged', (_e, day) => cb(day)),
});
