# combat (order 45, service `combat`)

Files: `src/systems/combat.js` (system + `Combat` service), `src/combat/config.js` (**all balance values**, `COMBAT`),
`src/combat/beam.js` (lantern beam visuals: two-layer additive light cone shader, glows, SpotLight),
`src/combat/flares.js` (flare projectiles, bursts, fixed light pool, aim preview arc), `src/combat/particles.js`
(one-draw-call additive spark/ember particles), `src/combat/numbers.js` (fallback floating damage numbers, DOM),
`src/combat/dummy.js` ("Schattenpuppe" training dummy).

Owns: damageable registry, damage resolution (types, crits, variance, combo bonus, resistances), status effects,
knockback, player weapons (melee lantern staff, lantern beam, flares), vehicle ramming damage, target lock, combat
feedback (sparks, hit-stop/shake extras, damage numbers, `sfx`/`vfx` events). Lights are created once at init
(beam SpotLight + 1–2 flare PointLights, intensity 0 while unused) so the scene's light count never changes.

## Controls (only while `state.mode === 'playing'`, not paused, player alive)
| action | effect |
|---|---|
| `attack` | handled by the player (3-hit combo); combat resolves each swing from `player:attack` |
| `beam` (hold, Q / RB) | lantern beam along the camera aim (or at the locked target); drains oil |
| `flare` (G / LB) | throw a flare (arc; at the locked target if locked) |
| `aim` (hold) | shows the flare trajectory arc + landing ring (if flares left). Gamepad: pressing `aim` soft-locks the best target, releasing clears it |
| `KeyT` / middle mouse | toggle target lock (best target in front of the camera) · `KeyZ` / `KeyX` cycle left / right |
| `dodge` | player roll i-frames; an enemy hit during a roll = **perfect dodge** (slow-mo, "Ausgewichen!", +8 oil) |

## Registering damageables
```js
const combat = game.get('combat');
const ent = combat.register({
  object,            // Object3D (optional if position given)
  position,          // Vector3 (live; default object.position) – feet / ground point
  radius: 0.6, height: 1.8,
  hp: 80, maxHp: 80,
  team: 'enemy',     // player attacks hit everything with team !== 'player'
  resist: { light: 1.5, physical: 0.8 },   // damage multipliers per type (default 1)
  xp: 15,            // in combat:kill
  onHit(info) {},    // see hit info below (called for every hit incl. DoT ticks, info.dot = true)
  onDeath(payload) {},
  applyKnockback(vec3) {},   // optional: receive knockback (m/s, may have y for ram lift). Without it combat
                             // slides `position` itself (friction, world.resolveCollision) – knockbackScale: 0 disables
  ref,               // optional: the object other systems pass around (events use `ref ?? entity` as `target`)
  rammable: true, lockable: true, persistent: false (true = stays registered when dead), invulnerable: false, boss: false,
});
```
`register` returns the same object, augmented with: `id`, `dead`/`alive`, `status {burning, stunned, scared}` (seconds left),
booleans `burning`, `stunned`, `scared`, `scaredFrom` (Vector3 – flee away from it), `inLight` (0..1, decays; > 0 while in
the beam or a flare), `knock` (Vector3), `lastHit` (game time). Killed entities are unregistered automatically (unless
`persistent`). Re-registering a dead entity revives it (hp untouched).

Hit info (`onHit`, `combat:hit`, `combat:dot`): `{target, entity, amount, type:'light'|'physical'|..., crit, source, kind,
position (Vector3), knockback (Vector3|null), knockDir {x,z}|null, killed, dot, attacker, finisher}`.
Sources: `melee`, `beam`, `flare`, `burn`, `ram`, or whatever the caller passes.

## Service API (`game.get('combat')`)
Registry / queries
- `register(e)` → e, `unregister(e)`, `find(entityOrRefOrObject)` → entity|null, `getAll(team?)`,
  `queryRadius(pos, r, excludeTeam = 'player')`, `center(e, out?)` (chest point)
Damage
- `damage(target, amount, opts)` → applied amount. `opts`: `type` ('physical'), `source`, `crit` (force), `canCrit`,
  `attacker`, `position`, `knockback` (Vector3 m/s), `stun` (s), `burn` (s), `scare` (s) + `scareFrom`, `dot` (aggregated tick:
  emits `combat:dot` instead of `combat:hit`, no crit/variance), `noVariance`. Passing the player (service, its object or
  `'player'`) forwards to `damagePlayer`.
- `damagePlayer(amount, source?, {type, source})` – **use this from enemies**: respects the roll i-frames with a perfect-dodge
  reward, then calls `player.damage`, shows a red number, emits `combat:hit {team:'player'}`.
- `kill(target, info?)`, `applyStatus(target, 'burning'|'stunned'|'scared', seconds, fromPos?)`
Weapons / resources (`state.combat`)
- `oil`, `maxOil`, `flares`, `maxFlares`, `beamActive`, `refillOil(n = all)`, `setMaxOil(n, refill = true)`,
  `addFlares(n = 1)`, `setMaxFlares(n)`, `throwFlare()` → bool, `setBeam(bool)` (force the beam on, for scripts/tests/touch)
- `mods` – progression multipliers: `{damage, melee, beam, flare, ram, critChance (+), critMultiplier (+), oilDrain, oilRegen, beamRange}`
- `config` – the `COMBAT` balance object (live; tweak for difficulty)
Target lock
- `findTarget({from, dir, range, cone, exclude})`, `lockOn(target)`, `clearLock()`, `toggleLock()`, `cycleTarget(±1)`,
  `lockTarget`. Uses `cameraRig.lockOn/clearLockOn`. Beam and flares aim at the locked target. Auto-clears on death / > 43 m.
Light (for Schatten AI)
- `getBeam()` → `{active, origin, direction, range, angle (rad), intensity}`; `beam` (same fields live + `dir`, `length`)
- `getFlares()` → `[{position, radius, intensity, remaining, active}]` (burning flare areas)
- `lightAt(pos)` → 0..1.5 extra light from beam/flares; `lightSources()` → `[{kind:'beam'|'flare', ...}]`
Misc
- `spawnDummy(pos?, {hp = 220, respawn = 3 s, yaw, xp = 0})` – training "Schattenpuppe" (4 m in front of the player by default),
  `clearDummies()`, `dummies`
- `setDamageNumbers(bool)` – built-in floating numbers (auto-off when the `ui` service has `damageNumbers === true`)
- `stats` `{kills, crits, damageDealt, hits}`, `combo` `{count, timer}`, `reset()`

## Mechanics (values in `src/combat/config.js`)
- **Melee** (from `player:attack`): cone = player reach + 0.35 m (+ target radius), arc + 20° (+25° aim assist within 4.2 m),
  line of sight via `world.raycastBlocking` (thin props ignored). Damage 20 × swing multiplier (1 / 1.1 / 1.8) × combo bonus.
  Hits 1–2 physical, finisher = **light** damage + 1.5 s burning + slam area (2.6 m around the impact). Knockback 3.8 / 4.6 / 10.5 m/s,
  stun 0 / 0.12 / 0.85 s. Finisher that connects: extra 95 ms hit-stop, shake, FOV punch; finisher kill → short slow-mo.
  (The camera rig adds its own hit-stop/shake on every `combat:hit`.)
- **Lantern beam**: 15 m cone, 17° half-angle, 34 light-dps at the centre (edges ~55 %, −30 % at max range), applies burning,
  blocked by buildings/walls (not by small props) and the ground. Drains 14 oil/s, needs 12 oil to start, sputters below 15.
  Damage is aggregated into `combat:dot` events every 0.4 s.
- **Oil**: max 100; regen (0.8 s after the beam stops) 2.2/s + 7 × `environment.lightLevelAt(player)` + **34/s within 6.5 m of a
  lit lantern** (`environment.lanternsNear`) or half that inside a burning flare (sparks stream from the lantern to the player).
  Refilled at dawn and on respawn.
- **Flares**: start 3, max 5, 0.55 s cooldown, regain 1 per 55 s while below 3, refill at dawn. Ballistic arc (15 m/s, bounces off
  walls), bursts on ground contact (after 0.18 s) or after 1.25 s: 26 light damage (falls off to 45 %), 7 m/s knockback, 0.6 s stun,
  2 s burning, 4.5 s **scared**; then a 6.5 s burning light area (7.5 m) dealing 9 dps and keeping Schatten scared.
- **Status**: burning 7 light-dps (max 3.5 s, embers), stunned (max 3 s, +15 % damage taken, yellow sparks above the head),
  scared (max 8 s, `scaredFrom`). Stun / scare / burning are *data* – AI reads `e.status` / booleans.
- **Crits**: 12 % (+`mods.critChance`) × 1.85 for melee and flare bursts; rams while boosting always crit. ±8 % variance.
- **Combo**: hits within 2.6 s of each other build `state.combat.combo`; +2 % damage per hit, max +30 %.
- **Ramming**: `vehicle:ram {kind:'enemy'}` for registered targets, plus combat's own test against `vehicle:sweep` for any
  registered entity (dummies, entities not in `enemies.getAll()`); 0.6 s per-target cooldown shared by both paths.
  Damage = `vehicle:ram.damage` (speed × 3.5, × 5 boosting), knockback forward/sideways 0.75 × speed + lift, 1.1 s stun.

## game.state.combat
`{oil, maxOil, flares, maxFlares, beam (bool), combo, comboMultiplier, locked, kills, refilling (bool – oil refilling at a lantern)}`
(HUD reads it; save may persist `oil/maxOil/flares/maxFlares/kills`, restored on `game:load`).

## Events
Emits
- `combat:hit {target, entity, amount, position, crit, type, source, kind, knockback, knockDir, killed, finisher}` (player hits:
  `{target: player, team:'player', ...}`)
- `combat:dot {...same, dot:true}` – aggregated beam / flare-area / burning ticks (show small numbers, no shake)
- `combat:kill {target, entity, position, xp, source, type, crit}`
- `combat:status {target, entity, status, duration, position}`, `combat:statusEnd {target, entity, status}`
- `combat:melee {index, hits, finisher, position}` (swing connected), `combat:whiff {index, position}`
- `combat:combo {count, multiplier}` (≥ 3), `combat:comboEnd {count}`, `combat:ram {target, entity, amount, speed, position}`
- `combat:beam {active}`, `combat:oilEmpty`, `combat:oilRefill {active, position?}`
- `combat:flareThrow {position, velocity, flares}`, `combat:flare {position, radius, duration, intensity}` (burst – light source),
  `combat:scare {position, radius, duration}`, `combat:flares {flares, added}`, `combat:throw {kind:'flare'}`
- `combat:perfectDodge {position, source}`, `combat:lock {target, entity}`, `combat:unlock`, `combat:register {entity}`
- `sfx {name, position, volume}`: `hit_physical`, `hit_light`, `hit_crit`, `hit_ram`, `enemy_kill`, `stun`, `beam_start`, `beam_stop`,
  `oil_empty`, `oil_refill`, `flare_throw`, `flare_bounce`, `flare_burst`, `flare_empty`, `perfect_dodge`, `lock_on`, `lock_off`
- `vfx {type}`: `hit {position, crit, damageType, direction, amount}`, `kill {position, damageType}`, `flare_burst {position, radius}`
- `ui:notify {kind:'warning'}`: "Lampenöl leer – lade an einer Laterne auf!", "Keine Fackeln mehr"
- Calls `cameraRig.hitStop/shake/fovPunch/slowMo/shakeAt/lockOn/clearLockOn`, `renderer.flash` (flare burst nearby)

Listens
- `player:attack` (melee), `vehicle:ram`, `vehicle:sweep`, `player:died` (beam off, unlock), `player:respawn` (refill oil),
  `time:phase` (dawn: refill flares + oil), `game:new` (reset), `game:load` (clamp state), `mode`
- Requests: `combat:damage {target, amount, ...opts}`, `combat:damagePlayer {amount, source, type}`, `combat:addFlares {amount}`,
  `combat:refillOil {amount?}`, `combat:lockToggle`, `combat:spawnDummy {position?, hp?, ...}`

## Testing
```js
const c = __game.get('combat'); __game.setMode('playing'); __game.get('environment').setTime(22);
c.spawnDummy(); c.setBeam(true);            // burn a dummy
c.lockOn(c.dummies[0]); c.throwFlare();      // flare at it
```
