// Pose = flat Float32Array: Euler XYZ per joint + pelvis position offset (x, y, z).
export const JOINTS = [
  'pelvis', 'spine', 'chest', 'neck', 'head',
  'clavL', 'armL', 'foreL', 'handL',
  'clavR', 'armR', 'foreR', 'handR',
  'thighL', 'shinL', 'footL',
  'thighR', 'shinR', 'footR',
];
export const J = Object.fromEntries(JOINTS.map((n, i) => [n, i * 3]));
export const OFF = JOINTS.length * 3;
export const POSE_SIZE = OFF + 3;
export const UPPER = ['spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR'];

export const newPose = () => new Float32Array(POSE_SIZE);

export function setJ(p, name, x = 0, y = 0, z = 0) { const i = J[name]; p[i] = x; p[i + 1] = y; p[i + 2] = z; }
export function addJ(p, name, x = 0, y = 0, z = 0) { const i = J[name]; p[i] += x; p[i + 1] += y; p[i + 2] += z; }

export function lerpPose(out, a, b, t) {
  for (let i = 0; i < POSE_SIZE; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}

/** Lerp only the listed joints of `out` toward `b`. */
export function blendJoints(out, b, names, t) {
  if (t <= 0) return;
  for (const n of names) { const i = J[n]; for (let k = 0; k < 3; k++) out[i + k] += (b[i + k] - out[i + k]) * t; }
}

/** Wrap all angles into (-PI, PI] (used for crossfade snapshots after a full roll). */
export function wrapAngles(p) {
  for (let i = 0; i < OFF; i++) {
    let a = p[i] % (Math.PI * 2);
    if (a > Math.PI) a -= Math.PI * 2; else if (a <= -Math.PI) a += Math.PI * 2;
    p[i] = a;
  }
}

/** Sparse key pose {joint: [x,y,z], off: [x,y,z]} written over `out` with weight t. */
export function applyKey(out, key, t = 1) {
  for (const n in key) {
    const v = key[n];
    const i = n === 'off' ? OFF : J[n];
    if (i === undefined) continue;
    for (let k = 0; k < 3; k++) if (v[k] !== undefined && v[k] !== null) out[i + k] += (v[k] - out[i + k]) * t;
  }
}

/** Sample sparse keyframes [{t, pose}] (t in 0..1, sorted) with smooth easing; returns a merged sparse pose. */
export function sampleKeys(keys, t, outKey = {}) {
  let a = keys[0], b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) if (t >= keys[i].t && t <= keys[i + 1].t) { a = keys[i]; b = keys[i + 1]; break; }
  if (t <= keys[0].t) { a = b = keys[0]; }
  const span = b.t - a.t;
  let u = span > 0 ? (t - a.t) / span : 0;
  const ease = b.ease || 'smooth';
  u = ease === 'out' ? 1 - (1 - u) * (1 - u) * (1 - u) : ease === 'in' ? u * u : u * u * (3 - 2 * u);
  for (const n in outKey) delete outKey[n];
  const names = new Set([...Object.keys(a.pose), ...Object.keys(b.pose)]);
  for (const n of names) {
    const va = a.pose[n] || b.pose[n], vb = b.pose[n] || a.pose[n];
    outKey[n] = [0, 1, 2].map((k) => (va[k] ?? 0) + ((vb[k] ?? 0) - (va[k] ?? 0)) * u);
  }
  return outKey;
}
