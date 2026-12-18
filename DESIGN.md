# VESPERA: Golden Hour — Game Design & Technical Contract

Browser 3D game (Three.js + Vite, plain JavaScript ES modules). UI text in **German**.

## Pitch
A sun-drenched Central-European old town (cobblestone, pastel facades, olive trees in planters,
bollards, parked scooters, street cafés — inspired by `IMG_5887.jpeg`). You are the
**Lichtkurier** (light courier) riding a vintage white scooter with black stripes.

**By day** (golden, warm, relaxed): ride through the town, take delivery jobs, earn money (Lire),
drift for style points, explore, collect hidden "Sonnensplitter" (sun shards).
**At golden hour** the music swells, the light turns orange and the warning bells ring.
**By night** the "Schatten" (shadow creatures) crawl out of alleys and shadows. They fear light.
Survive until dawn: defend the town's lanterns, fight with your lantern beam, flares and melee,
ride to escape and to ram. Every 5th night is a boss night ("Die Lange Nacht").
**At dawn** you get rewards, then upgrade the scooter, gear and skills. Each day gets harder.

Genre mix chosen from 2026 market data: action-adventure + RPG progression + survival,
with vehicle driving and roguelite day/night runs.

Core loop: Deliver (day) → Earn → Upgrade → Survive (night) → Rewards → repeat.
Meta: player level, skill tree, scooter garage (paints, parts), season pass with in-game XP only
(no real-money payments), achievements, daily challenges, photo mode.

Art direction: stylized realism, warm golden palette by day (#f2c27b, #e8a45c, cream facades #efe3c8),
cold blue/violet night (#1b1f3a, #5a4b8a) with glowing amber lanterns. Strong bloom, soft shadows,
filmic tone mapping, slight film grain and vignette — like the reference photo's look.
Original game: no real brands, logos, or characters (the scooter has no brand name).

## Architecture contract (MUST follow)
- `src/core/game.js` — core (`Game`, `EventBus`). Do not change its public API; small, backwards-compatible additions are OK.
- `src/main.js` — auto-loads every `src/systems/*.js`. **Never** add imports here.
- Each system is one file `src/systems/<name>.js` exporting
  `export default { name, order, init(game), update(dt, game, rawDt), dispose() }`.
  Helpers for a system go in `src/<name>/...` (its own folder). Edit only files you own.
- Systems communicate only via `game.events` (pub/sub), `game.state` (shared state), and
  services (`game.provide(name, obj)`, `game.get(name)`, `await game.waitFor(name)`).
- `dt` is 0 while paused. UI/menus that animate while paused use `rawDt`.
- The renderer draws on the `frame` event, after all systems updated.
- No new npm dependencies. `three` and its `three/addons/...` are available.
- All assets are procedural (code-generated geometry, canvas textures, WebAudio). No external downloads.
- Performance: aim for 60 FPS on a mid laptop. Use InstancedMesh / merged geometry, share materials,
  respect `game.get('renderer').quality` ('low'|'medium'|'high').
- Each system documents its public API in `docs/systems/<name>.md` (services, events it emits/listens to).
  Read the other docs in `docs/systems/` before integrating with a system.

## Systems, order, services (ownership)
| order | file | service | owns |
|---|---|---|---|
| 0 | renderer.js | `renderer` | WebGLRenderer, scene, camera object, EffectComposer + post-processing (bloom, tone mapping, vignette, grain, color grading), quality presets, resize. Sets `game.scene/camera/renderer`. |
| 5 | input.js | `input` | keyboard/mouse (pointer lock), gamepad, touch controls; action map |
| 8 | materials.js | `materials` | procedural canvas textures + shared PBR materials library |
| 15 | environment.js | `environment` | sky, sun/moon, day–night cycle, fog, lighting, weather |
| 20 | world.js | `world` | old-town generation, buildings, props, colliders, ground height, POIs |
| 30 | player.js | `player` | character model, animation, on-foot controller |
| 32 | vehicle.js | `vehicle` | scooter model, physics, mount/dismount, drift, boost |
| 40 | camera.js | `cameraRig` | third-person camera, collision, shake, FOV kick, photo mode camera |
| 45 | combat.js | `combat` | damageables, hits, lantern beam, flares, melee, damage numbers events |
| 50 | enemies.js | `enemies` | Schatten types, spawning at night, AI, bosses |
| 52 | npcs.js | `npcs` | daytime townsfolk, cafés, ambient life, traffic |
| 60 | missions.js | `missions` | deliveries, story, objectives, waypoints, daily challenges |
| 62 | progression.js | `progression` | XP, levels, money, skill tree, upgrades, garage, season pass, achievements |
| 70 | vfx.js | `vfx` | particles, trails, sparks, dust, impacts, light shafts, decals |
| 75 | audio.js | `audio` | adaptive procedural music + SFX + ambience (WebAudio) |
| 90 | ui.js | `ui` | HUD, main menu, pause, settings, minimap, notifications, shop screens |
| 95 | save.js | `save` | localStorage save/load, autosave |
| 99 | director.js | `director` | game flow: boot → menu → playing, night/day waves, difficulty, tutorial |

## Core events (names are fixed; payloads may grow)
- `ready`, `frame {dt, raw}`, `mode {mode, prev}` (core)
- `time:phase {phase:'day'|'golden'|'night'|'dawn', day}` (environment)
- `player:damaged {amount, source}`, `player:died`, `player:healed {amount}`
- `vehicle:mount`, `vehicle:dismount`, `vehicle:drift {score}`, `vehicle:crash {speed}`
- `combat:hit {target, amount, position, crit}`, `combat:kill {target, position, xp}`
- `enemy:spawn {enemy}`, `boss:spawn {boss}`, `boss:defeated {boss}`
- `mission:start|update|complete|fail {mission}`
- `money:change {amount, total}`, `xp:gain {amount}`, `level:up {level}`, `achievement {id, title}`
- `ui:notify {text, kind}`, `sfx {name, position?, volume?}`, `vfx {type, position, ...}`
- `night:start {night}`, `night:end {night, survived}`, `game:new`, `game:load`, `game:save`
