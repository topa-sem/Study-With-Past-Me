'use strict';
// Renders SVG strings to PNG files with Chromium, inside a hidden Electron window.

const { BrowserWindow } = require('electron');
const fs = require('fs');

class SvgRenderer {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }

  async open() {
    this.win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { sandbox: true } });
    await this.win.loadURL(`data:text/html,<canvas id="c" width="${this.width}" height="${this.height}"></canvas>`);
  }

  async toPng(svg, file) {
    const url = await this.win.webContents.executeJavaScript(`(async () => {
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(svg)});
      await img.decode();
      const c = document.getElementById('c');
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    })()`);
    fs.writeFileSync(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  }

  close() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
  }
}

module.exports = { SvgRenderer };
