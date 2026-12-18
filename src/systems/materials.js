// VESPERA materials system (order 8, service 'materials').
// Procedural canvas textures (colour + normal + packed AO/roughness/metal) and a shared,
// lazily-built material library. See docs/systems/materials.md.
import { MaterialLibrary } from '../materials/library.js';

let lib = null;
const offs = [];

export default {
  name: 'materials',
  order: 8,
  init(game) {
    lib = new MaterialLibrary(game);
    game.provide('materials', lib);
    offs.push(game.events.on('time:phase', (p) => { if (p?.phase) lib.onPhase(p.phase); }));
    offs.push(game.events.on('materials:lightLevel', (p) => lib.setLightLevel(p?.level ?? 0, p?.duration ?? 3)));
    offs.push(game.events.on('renderer:quality', (p) => {
      if (!p?.quality) return;
      lib.setAnisotropy();
      // Regenerate texture resolution only on an explicit user choice (auto step-downs would hitch mid-game).
      if (p.quality !== lib.quality && p.mode && p.mode !== 'auto') lib.rebuild(p.quality);
      else if (p.quality !== lib.quality && lib._textures.size === 0) lib.quality = p.quality;
    }));
    const phase = game.state.time?.phase ?? game.state.environment?.phase;
    if (phase) lib.onPhase(phase);
  },
  update(dt, game, raw) { lib?.update(dt, raw ?? dt); },
  dispose() { offs.splice(0).forEach((f) => f()); lib?.dispose(); lib = null; },
};
