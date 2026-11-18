// Perceptual "difference hash" (dHash) of a picture: shrink to 9×8 grey pixels and record, for each row, whether
// each pixel is brighter than its right-hand neighbour. Resizing, recompression, small crops and brightness
// changes barely move it; a different photo lands about 32 bits away. Two pictures within 10 bits of each
// other are treated as the same photo.
export const SAME_PHOTO_BITS = 10;

/** dHash as 16 hex characters, from RGBA pixels (width × height × 4 bytes). */
export function dhashRgba(rgba, width, height) {
  const W = 9, H = 8, grey = new Float64Array(W * H);
  // Box-average each output cell, so the hash does not depend on which source pixels a resize happened to pick.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor((x * width) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / W));
    const y0 = Math.floor((y * height) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / H));
    let s = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const i = (yy * width + xx) * 4;
      s += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]; n++;
    }
    grey[y * W + x] = s / n;
  }
  let hex = '';
  for (let y = 0; y < H; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (grey[y * W + x] > grey[y * W + x + 1] ? 1 : 0);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** Number of differing bits between two dHashes. */
export function hamming(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i += 2) {
    let x = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/** A rough 0-1 quality for a listing photo: resolution, then a penalty for panoramas and slivers. */
export function photoQuality(m) {
  if (!m?.w || !m?.h) return 0.5;
  const res = Math.min(1, Math.min(m.w, m.h) / 1200);
  const ratio = Math.max(m.w, m.h) / Math.min(m.w, m.h);
  return res * (ratio > 2.2 ? 0.6 : 1);
}

/** Below this many pixels on the short side a photo looks poor on a listing card. */
export const MIN_SIDE = 320;

/** Where a photo's facts are stored, from its imageKey: Commons files by file name, other photos by URL. */
export const metaKeyOf = (key) => (!key ? null : key.startsWith('commons:') ? key : `url:${key}`);
