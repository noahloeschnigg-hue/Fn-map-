import { Game } from './core/game.js';

// Every file in src/systems/ is a system and registers itself here automatically.
// Do not add imports to this file: add a new file in src/systems/ instead.
const modules = import.meta.glob('./systems/*.js', { eager: true });

const game = new Game({
  container: document.getElementById('game'),
  ui: document.getElementById('ui'),
});
for (const [path, mod] of Object.entries(modules)) {
  if (mod.default && typeof mod.default === 'object') game.register(mod.default);
  else console.warn('System without default export:', path);
}
window.__game = game; // for debugging and automated play-tests
game.start();
