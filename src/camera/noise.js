// Seeded 1D Perlin (gradient) noise for smooth, organic camera shake.
const P = new Uint8Array(512);
(() => {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = 0x9e3779b9;
  for (let i = 255; i > 0; i--) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    const j = s % (i + 1);
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
})();

const grad = (h, x) => ((h & 15) / 7.5 - 1) * x;

/** Perlin noise in roughly -1..1, smooth, period 256. */
export function perlin1(x) {
  const fi = Math.floor(x);
  const f = x - fi;
  const i = fi & 255;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = grad(P[i], f), b = grad(P[i + 1], f - 1);
  return (a + u * (b - a)) * 2;
}

/** Two-octave fractal noise. */
export function fbm1(x) { return perlin1(x) * 0.7 + perlin1(x * 2.13 + 31.7) * 0.3; }
