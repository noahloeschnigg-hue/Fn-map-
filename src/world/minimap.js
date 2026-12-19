// Top-down minimap image of the town generated from the surface raster + building occupancy.
import { SURF, RASTER, WALL } from './layout.js';

const COLORS = {
  [SURF.NONE]: [154, 168, 106], [SURF.COUNTRY]: [150, 166, 102], [SURF.BLOCK]: [205, 196, 178], [SURF.PARK]: [138, 176, 98],
  [SURF.PATH]: [226, 210, 170], [SURF.SIDEWALK]: [222, 213, 196], [SURF.PLAZA]: [236, 224, 198], [SURF.PROMENADE]: [226, 216, 196],
  [SURF.ALLEY]: [214, 202, 178], [SURF.ROAD]: [96, 96, 102], [SURF.WATER]: [84, 140, 170], [SURF.BRIDGE]: [196, 182, 152], [SURF.RESERVED]: [150, 112, 92],
};

export function createMinimap(layout, occ, size = 512) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const img = g.createImageData(size, size);
  const N = layout.N, scale = N / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = Math.floor(x * scale), j = Math.floor(y * scale), k = j * N + i;
    let c = COLORS[layout.surf[k]] || COLORS[0];
    if (occ[k]) c = [140, 118, 100];
    const o = (y * size + x) * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // walls
  const w2m = (v) => ((v + RASTER) / (RASTER * 2)) * size;
  g.strokeStyle = 'rgb(110,92,70)'; g.lineWidth = Math.max(2, size / 170);
  g.strokeRect(w2m(-WALL), w2m(-WALL), w2m(WALL) - w2m(-WALL), w2m(WALL) - w2m(-WALL));
  for (const gt of layout.gates) {
    g.fillStyle = 'rgb(96,96,102)';
    const r = (gt.width / 2) / (RASTER * 2) * size;
    if (gt.axis === 'x') g.fillRect(w2m(gt.x) - 3, w2m(gt.z) - r, 6, r * 2); else g.fillRect(w2m(gt.x) - r, w2m(gt.z) - 3, r * 2, 6);
  }
  return {
    canvas: cv, size,
    bounds: { minX: -RASTER, maxX: RASTER, minZ: -RASTER, maxZ: RASTER },
    /** world -> normalised map coords (0..1, v down = +z) */
    worldToMap: (x, z) => [(x + RASTER) / (RASTER * 2), (z + RASTER) / (RASTER * 2)],
    mapToWorld: (u, v) => [u * RASTER * 2 - RASTER, v * RASTER * 2 - RASTER],
  };
}
