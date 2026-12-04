'use strict';
// WebM files written by MediaRecorder have no Duration in their header, which makes
// players show an unknown length and seek poorly. After a recording is finished we
// insert (or overwrite) the Segment > Info > Duration element. The rest of the file is
// streamed unchanged, so this works for long recordings without loading them in memory.

const fs = require('fs');
const { pipeline } = require('stream/promises');

const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_SEEKHEAD = 0x114d9b74;
const ID_CUES = 0x1c53bb6b;
const ID_TIMECODESCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;

function readId(buf, pos) {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  let len = 1;
  let mask = 0x80;
  while (len <= 4 && !(first & mask)) { len++; mask >>= 1; }
  if (len > 4 || pos + len > buf.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + buf[pos + i];
  return { id, len };
}

function readSize(buf, pos) {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
  if (len > 8 || pos + len > buf.length) return null;
  let value = first & (mask - 1);
  let unknown = value === mask - 1;
  for (let i = 1; i < len; i++) {
    value = value * 256 + buf[pos + i];
    if (buf[pos + i] !== 0xff) unknown = false;
  }
  return { value, len, unknown };
}

function encodeSize(value, len) {
  if (value >= 2 ** (7 * len) - 1) return null;
  const out = Buffer.alloc(len);
  let v = value;
  for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
  out[0] |= 0x80 >> (len - 1);
  return out;
}

function minSizeLen(value) {
  for (let len = 1; len <= 8; len++) if (value < 2 ** (7 * len) - 1) return len;
  return 8;
}

function readUInt(buf, pos, len) {
  let v = 0;
  for (let i = 0; i < len; i++) v = v * 256 + buf[pos + i];
  return v;
}

/**
 * Write `durationMs` into the WebM header of `file`.
 * Returns true when the file was patched, false when the layout was not one we
 * can safely patch (the file is then left untouched).
 */
async function setWebmDuration(file, durationMs) {
  if (!(durationMs > 0)) return false;
  const fh = await fs.promises.open(file, 'r');
  let buf;
  try {
    const head = Buffer.alloc(64 * 1024);
    const { bytesRead } = await fh.read(head, 0, head.length, 0);
    buf = head.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }

  const ebml = readId(buf, 0);
  if (!ebml || ebml.id !== ID_EBML) return false;
  const ebmlSize = readSize(buf, ebml.len);
  if (!ebmlSize || ebmlSize.unknown) return false;
  let pos = ebml.len + ebmlSize.len + ebmlSize.value;

  const seg = readId(buf, pos);
  if (!seg || seg.id !== ID_SEGMENT) return false;
  const segSizePos = pos + seg.len;
  const segSize = readSize(buf, segSizePos);
  if (!segSize) return false;
  pos = segSizePos + segSize.len;

  while (pos < buf.length) {
    const child = readId(buf, pos);
    if (!child) return false;
    const size = readSize(buf, pos + child.len);
    if (!size) return false;
    const dataStart = pos + child.len + size.len;

    // Shifting bytes would break absolute offsets stored in these elements.
    if (child.id === ID_SEEKHEAD || child.id === ID_CUES) return false;

    if (child.id === ID_INFO) {
      if (size.unknown) return false;
      const dataEnd = dataStart + size.value;
      if (dataEnd > buf.length) return false;

      let timecodeScale = 1e6;
      let durPos = -1;
      let durLen = 0;
      let q = dataStart;
      while (q < dataEnd) {
        const iid = readId(buf, q);
        if (!iid) return false;
        const isz = readSize(buf, q + iid.len);
        if (!isz || isz.unknown) return false;
        const ds = q + iid.len + isz.len;
        if (iid.id === ID_TIMECODESCALE && isz.value <= 8) timecodeScale = readUInt(buf, ds, isz.value) || 1e6;
        if (iid.id === ID_DURATION) { durPos = ds; durLen = isz.value; }
        q = ds + isz.value;
      }
      const durValue = (durationMs * 1e6) / timecodeScale;

      if (durPos >= 0) {
        const b = Buffer.alloc(durLen);
        if (durLen === 4) b.writeFloatBE(durValue, 0);
        else if (durLen === 8) b.writeDoubleBE(durValue, 0);
        else return false;
        const wh = await fs.promises.open(file, 'r+');
        try { await wh.write(b, 0, b.length, durPos); } finally { await wh.close(); }
        return true;
      }

      const durEl = Buffer.alloc(11);
      durEl[0] = 0x44; durEl[1] = 0x89; durEl[2] = 0x88; // ID + size (8)
      durEl.writeDoubleBE(durValue, 3);
      const newData = Buffer.concat([buf.subarray(dataStart, dataEnd), durEl]);
      const newSize = encodeSize(newData.length, Math.max(size.len, minSizeLen(newData.length)));
      if (!newSize) return false;
      const newInfo = Buffer.concat([buf.subarray(pos, pos + child.len), newSize, newData]);
      const delta = newInfo.length - (dataEnd - pos);

      const prefix = Buffer.from(buf.subarray(0, pos));
      if (!segSize.unknown) {
        const s = encodeSize(segSize.value + delta, segSize.len);
        if (!s) return false;
        s.copy(prefix, segSizePos);
      }

      const tmp = file + '.patching';
      const out = fs.createWriteStream(tmp);
      out.write(prefix);
      out.write(newInfo);
      await pipeline(fs.createReadStream(file, { start: dataEnd }), out);
      await fs.promises.rename(tmp, file);
      return true;
    }

    if (size.unknown) return false; // reached a cluster before finding Info
    pos = dataStart + size.value;
  }
  return false;
}

module.exports = { setWebmDuration };
