import { el, icon, hydrateIcons } from './util.js';
import { setSoundsEnabled } from './sounds.js';
import { StudyCall } from './call.js';
import { Dashboard } from './dashboard.js';
import { RecordingsView } from './recordings.js';
import { SettingsView } from './settings.js';

const api = window.api;
const CAMERA_KEYS = ['cameraId', 'resolution', 'fps'];

const app = {
  settings: null,
  info: null,
  view: null,
  views: {},
  recording: false,

  async init() {
    hydrateIcons();
    const info = await api.init();
    this.info = info;
    this.settings = info.settings;
    setSoundsEnabled(this.settings.sounds);

    this.views = {
      study: new StudyCall(this),
      dashboard: new Dashboard(this),
      recordings: new RecordingsView(this),
      settings: new SettingsView(this),
    };

    for (const btn of document.querySelectorAll('.rail-btn')) {
      btn.addEventListener('click', () => this.go(btn.dataset.view));
    }
    api.onDayChanged(() => { if (this.view !== 'study' || !this.recording) this.refreshCurrent(); });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') document.getElementById('tooltip').hidden = true;
    });
    await this.go('study');
  },

  async go(name) {
    if (!this.views[name]) return;
    if (this.view === name) return this.refreshCurrent();
    const prev = this.view;
    this.view = name;
    for (const btn of document.querySelectorAll('.rail-btn')) btn.classList.toggle('active', btn.dataset.view === name);
    for (const v of document.querySelectorAll('.view')) v.classList.toggle('active', v.id === `view-${name}`);
    if (prev) this.views[prev].leave();
    document.getElementById('tooltip').hidden = true;
    try {
      await this.views[name].enter();
    } catch (err) {
      console.error(err);
      this.toast(err.message || String(err), { kind: 'error' });
    }
  },

  refreshCurrent() {
    return this.views[this.view].enter();
  },

  applySettings(settings, changedKeys = []) {
    this.settings = settings;
    setSoundsEnabled(settings.sounds);
    if (changedKeys.some((k) => CAMERA_KEYS.includes(k))) this.views.study.applyCameraSettings();
    this.views.study.render();
  },

  setRecording(on) {
    this.recording = on;
    document.querySelector('.rail-rec').hidden = !on;
  },

  sessionsChanged() {
    // Views reload their data on enter(), so nothing is cached here.
  },

  // ---------------------------------------------------------------- toasts

  toast(message, { kind = 'info', timeout = 5000 } = {}) {
    const box = document.getElementById('toasts');
    const iconName = kind === 'good' ? 'check' : kind === 'error' || kind === 'warn' ? 'info' : null;
    const node = el('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' },
      iconName ? icon(iconName, 18) : null,
      el('span', { text: message }),
      el('button', { class: 'toast-x', 'aria-label': 'Dismiss', onclick: () => close() }, icon('close', 14)));
    const close = () => {
      node.classList.add('out');
      setTimeout(() => node.remove(), 200);
    };
    box.append(node);
    while (box.children.length > 4) box.firstElementChild.remove();
    setTimeout(close, timeout);
  },

  // ---------------------------------------------------------------- dialogs

  modal({ title, body, actions = [], wide = false, onClose }) {
    const dlg = document.getElementById('modal');
    return new Promise((resolve) => {
      let result = null;
      const buttons = actions.map((a) => el('button', {
        class: `btn ${a.kind === 'primary' ? 'btn-primary' : a.kind === 'danger' ? 'btn-danger' : ''}`,
        onclick: () => { result = typeof a.value === 'function' ? a.value() : a.value; if (result !== undefined) dlg.close(); },
      }, a.label));
      dlg.className = `modal ${wide ? 'wide' : ''}`;
      dlg.replaceChildren(
        el('div', { class: 'modal-head' },
          el('h2', { text: title }),
          el('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close', 18))),
        el('div', { class: 'modal-body' }, body),
        buttons.length ? el('div', { class: 'modal-actions' }, buttons) : null);
      dlg.addEventListener('close', () => {
        if (onClose) onClose();
        resolve(result);
      }, { once: true });
      if (dlg.open) dlg.close();
      dlg.showModal();
      const primary = dlg.querySelector('.btn-primary, .btn-danger, input');
      if (primary) primary.focus();
    });
  },

  async confirm({ title, message, confirmLabel = 'OK', danger = false }) {
    const res = await this.modal({
      title,
      body: el('p', { text: message }),
      actions: [
        { label: 'Cancel', value: false },
        { label: confirmLabel, value: true, kind: danger ? 'danger' : 'primary' },
      ],
    });
    return res === true;
  },

  async prompt({ title, label, value = '', min, max }) {
    const input = el('input', { class: 'input', type: 'number', value, min, max });
    const read = () => {
      const v = Math.round(Number(input.value));
      if (!Number.isFinite(v) || v < min || v > max) { input.classList.add('invalid'); return undefined; }
      return v;
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const v = read();
        if (v !== undefined) { dlg.returnValueNumber = v; dlg.close(); }
      }
    });
    const dlg = document.getElementById('modal');
    dlg.returnValueNumber = null;
    const res = await this.modal({
      title,
      body: el('label', { class: 'prompt-label' }, el('span', { class: 'muted small', text: `${label} (${min}–${max})` }), input),
      actions: [
        { label: 'Cancel', value: null },
        { label: 'OK', value: read, kind: 'primary' },
      ],
    });
    return res ?? dlg.returnValueNumber;
  },
};

app.init().catch((err) => {
  console.error(err);
  document.body.append(el('pre', { class: 'fatal', text: `Failed to start: ${err.stack || err}` }));
});
