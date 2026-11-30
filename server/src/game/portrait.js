// Portraits: the head of a player's voxel character, rendered once by the game in the player's own browser and kept on
// the server so the dashboards can show it as a plain image (GET api/portraits/<player>.png, see http.js). This file is
// the server's check of what the client posts (the 'portrait' action, actions.js) and the neutral placeholder.
//
//   parsePortrait(base64) -> { png, sha, bytes, width, height }   throws fail(400, ..., code 'bad_portrait') for anything that is not a small PNG
//   parseLook(text)       -> the look key, a short opaque string the client builds from its loadout and appearance
//   placeholderPng()      -> a Buffer: a small grey head and shoulders, for demo data
// A portrait is a PNG of a few KB at most: signature, chunk lengths and CRCs are checked, and only the chunks a canvas
// writes are allowed, so the server never serves anything but a plain picture.
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { fail } from '../engine/store.js';

export const PORTRAIT_MAX_BYTES = 48 * 1024;
export const PORTRAIT_MIN_PX = 16;
export const PORTRAIT_MAX_PX = 256;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHUNKS = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'gAMA', 'sRGB', 'cHRM', 'pHYs']);
const LOOK = /^[\x20-\x7e]{1,400}$/;
const refuse = (message) => Object.assign(fail(400, message), { code: 'bad_portrait' });

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (buffer) => { let c = 0xffffffff; for (const byte of buffer) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function parseLook(text) {
  if (typeof text !== 'string' || !LOOK.test(text)) throw refuse('A portrait needs the look it shows (up to 400 printable characters)');
  return text;
}

export function parsePortrait(base64) {
  if (typeof base64 !== 'string' || !base64.length || base64.length > Math.ceil(PORTRAIT_MAX_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4) {
    throw refuse(`A portrait is a PNG of at most ${PORTRAIT_MAX_BYTES / 1024} KB, base64`);
  }
  const png = Buffer.from(base64, 'base64');
  if (png.length > PORTRAIT_MAX_BYTES || png.length < 33 || !png.subarray(0, 8).equals(SIGNATURE)) throw refuse('A portrait must be a PNG');
  let at = 8, width = 0, height = 0, first = true, ended = false, data = 0;
  while (at < png.length) {
    if (ended || at + 12 > png.length) throw refuse('The PNG is damaged');
    const length = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8);
    if (length > png.length || at + 12 + length > png.length) throw refuse('The PNG is damaged');
    if (!CHUNKS.has(type)) throw refuse(`The PNG has a "${type.replace(/[^\x20-\x7e]/g, '?')}" chunk; only a plain picture is accepted`);
    if (png.readUInt32BE(at + 8 + length) !== crc32(png.subarray(at + 4, at + 8 + length))) throw refuse('The PNG is damaged');
    if (first) {
      if (type !== 'IHDR' || length !== 13) throw refuse('The PNG is damaged');
      width = png.readUInt32BE(at + 8); height = png.readUInt32BE(at + 12);
      first = false;
    } else if (type === 'IHDR') throw refuse('The PNG is damaged');
    if (type === 'IDAT') data += length;
    if (type === 'IEND') ended = true;
    at += 12 + length;
  }
  if (!ended || !data) throw refuse('The PNG is damaged');
  if (width < PORTRAIT_MIN_PX || height < PORTRAIT_MIN_PX || width > PORTRAIT_MAX_PX || height > PORTRAIT_MAX_PX || width !== height) {
    throw refuse(`A portrait is square, ${PORTRAIT_MIN_PX} to ${PORTRAIT_MAX_PX} pixels wide`);
  }
  return { png, sha: createHash('sha256').update(png).digest('hex').slice(0, 16), bytes: png.length, width, height };
}

// ---- the placeholder: a 32x32 head and shoulders in a neutral grey (hand-drawn from two shapes, no image file) ----
const chunk = (type, body) => {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0); out.write(type, 4, 'latin1'); body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
};
let placeholder = null;
export function placeholderPng() {
  if (placeholder) return placeholder;
  const N = 32, rows = Buffer.alloc((N * 4 + 1) * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const head = ((x - 15.5) / 7.2) ** 2 + ((y - 12.5) / 8.2) ** 2 <= 1;
      const shoulders = y >= 23 && ((x - 15.5) / 14) ** 2 + ((y - 33) / 11) ** 2 <= 1;
      if (!head && !shoulders) continue;
      const at = y * (N * 4 + 1) + 1 + x * 4;
      const shade = head && y < 12 ? 0x8c : head ? 0x7c : 0x6a; // a little light from above
      rows[at] = shade; rows[at + 1] = shade - 4; rows[at + 2] = shade - 10; rows[at + 3] = 255;
    }
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(N, 0); header.writeUInt32BE(N, 4); header[8] = 8; header[9] = 6;
  placeholder = Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  return placeholder;
}
