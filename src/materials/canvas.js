// Low-level procedural texture helpers: seeded RNG, tileable fbm noise fields,
// wrap-aware drawing, box blur, height -> normal / ORM packing.
// All float fields are Float32Array(size*size), row-major, row 0 = top of the canvas.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
export function ctx2d(c) { return c.getContext('2d', { willReadFrequently: true }); }

const smooth = (t) => t * t * (3 - 2 * t);

/**
 * Tileable value-noise fbm. freq = lattice cells across the tile for octave 0.
 * sx/sy stretch the lattice per axis (e.g. sx=8, sy=0.5 -> vertical streaks). Returns 0..1 normalised.
 */
export function fbm(size, { freq = 4, octaves = 4, gain = 0.5, lacunarity = 2, seed = 1, sx = 1, sy = 1, normalize = true } = {}) {
  const out = new Float32Array(size * size);
  const rand = mulberry32(seed);
  let amp = 1;
  const i0x = new Int32Array(size), i1x = new Int32Array(size), tx = new Float32Array(size);
  for (let o = 0; o < octaves; o++) {
    const f = freq * Math.pow(lacunarity, o);
    const fx = Math.max(1, Math.round(f * sx)), fy = Math.max(1, Math.round(f * sy));
    const lat = new Float32Array(fx * fy);
    for (let i = 0; i < lat.length; i++) lat[i] = rand();
    for (let x = 0; x < size; x++) {
      const u = (x / size) * fx; const i = Math.floor(u);
      i0x[x] = i % fx; i1x[x] = (i + 1) % fx; tx[x] = smooth(u - i);
    }
    for (let y = 0; y < size; y++) {
      const v = (y / size) * fy; const j = Math.floor(v);
      const r0 = (j % fy) * fx, r1 = ((j + 1) % fy) * fx; const ty = smooth(v - j);
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const a = lat[r0 + i0x[x]], b = lat[r0 + i1x[x]], c = lat[r1 + i0x[x]], d = lat[r1 + i1x[x]];
        const t = tx[x];
        const top = a + (b - a) * t, bot = c + (d - c) * t;
        out[row + x] += (top + (bot - top) * ty) * amp;
      }
    }
    amp *= gain;
  }
  if (normalize) normalizeField(out);
  return out;
}

export function normalizeField(a) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = mx > mn ? 1 / (mx - mn) : 0;
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - mn) * k;
  return a;
}

/** Separable box blur with wrap-around (tileable), repeated `passes` times (~gaussian). */
export function blurField(src, size, radius, passes = 2) {
  const r = Math.max(1, Math.round(radius));
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const inv = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < size; y++) { // horizontal
      const row = y * size; let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[row + ((k % size) + size) % size];
      for (let x = 0; x < size; x++) {
        b[row + x] = sum * inv;
        sum += a[row + (x + r + 1) % size] - a[row + ((x - r) % size + size) % size];
      }
    }
    for (let x = 0; x < size; x++) { // vertical
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += b[(((k % size) + size) % size) * size + x];
      for (let y = 0; y < size; y++) {
        a[y * size + x] = sum * inv;
        sum += b[((y + r + 1) % size) * size + x] - b[(((y - r) % size + size) % size) * size + x];
      }
    }
  }
  return a;
}

/** Reads one channel (0=R) of a canvas into a 0..1 float field. */
export function readChannel(canvas, ch = 0) {
  const s = canvas.width;
  const d = ctx2d(canvas).getImageData(0, 0, s, canvas.height).data;
  const out = new Float32Array(s * canvas.height);
  for (let i = 0, j = ch; i < out.length; i++, j += 4) out[i] = d[j] / 255;
  return out;
}

/** Calls fn(x, y) for every tile-offset copy of the rect that intersects the tile. */
export function wrapRect(size, x, y, w, h, fn) {
  for (let ox = -size; ox <= size; ox += size) {
    for (let oy = -size; oy <= size; oy += size) {
      const X = x + ox, Y = y + oy;
      if (X + w < 0 || Y + h < 0 || X > size || Y > size) continue;
      fn(X, Y);
    }
  }
}

export function roundRectPath(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Per-pixel colour pass. fn(i, x, y, px) where px = [r,g,b,a] 0..255, mutate in place. */
export function shade(canvas, fn) {
  const g = ctx2d(canvas); const w = canvas.width, h = canvas.height;
  const img = g.getImageData(0, 0, w, h); const d = img.data;
  const px = [0, 0, 0, 0];
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const j = i * 4;
      px[0] = d[j]; px[1] = d[j + 1]; px[2] = d[j + 2]; px[3] = d[j + 3];
      fn(i, x, y, px);
      d[j] = px[0]; d[j + 1] = px[1]; d[j + 2] = px[2]; d[j + 3] = px[3];
    }
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

/** Height field -> tangent-space normal map canvas (OpenGL convention, +Y = up in texture). */
export function heightToNormal(h, size, strength = 2) {
  const c = makeCanvas(size); const g = ctx2d(c);
  const img = g.createImageData(size, size); const d = img.data;
  const s = strength * size / 256;
  for (let y = 0; y < size; y++) {
    const ym = ((y - 1 + size) % size) * size, yp = ((y + 1) % size) * size, yr = y * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      // Sobel
      const tl = h[ym + xm], t = h[ym + x], tr = h[ym + xp];
      const l = h[yr + xm], r = h[yr + xp];
      const bl = h[yp + xm], b = h[yp + x], br = h[yp + xp];
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dx * s, ny = dy * s, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz); nx *= inv; ny *= inv; nz *= inv;
      const j = (yr + x) * 4;
      d[j] = (nx * 0.5 + 0.5) * 255; d[j + 1] = (ny * 0.5 + 0.5) * 255; d[j + 2] = (nz * 0.5 + 0.5) * 255; d[j + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Cavity AO from height: darker where the surface is lower than its blurred neighbourhood. */
export function cavityAO(h, size, radius, strength = 2.5) {
  const bl = blurField(h, size, radius, 2);
  const ao = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) ao[i] = Math.max(0, Math.min(1, 1 - Math.max(0, bl[i] - h[i]) * strength));
  return ao;
}

/** Packs AO (R), roughness (G), metalness (B) into a canvas. Values: Float32Array or number. */
export function packORM(size, ao, rough, metal) {
  const c = makeCanvas(size); const g = ctx2d(c);
  const img = g.createImageData(size, size); const d = img.data;
  const get = (v, i) => (typeof v === 'number' ? v : v ? v[i] : 1);
  for (let i = 0, j = 0; i < size * size; i++, j += 4) {
    d[j] = get(ao, i) * 255; d[j + 1] = get(rough, i) * 255; d[j + 2] = (metal == null ? 0 : get(metal, i)) * 255; d[j + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
