# player (order 30, service `player`)

Files: `src/systems/player.js` (service + controller), `src/player/rig.js` (character model / hierarchical rig),
`src/player/animator.js` (procedural animation, IK, secondary motion, attack keyframes), `src/player/pose.js` (pose maths).

The **Lichtkurier**: stylised courier built from primitives (orange courier jacket with reflective bands, cream
vintage helmet with a black stripe and goggles, red scarf with a flapping tail, messenger bag on the right hip,
brass-and-iron lantern on the left hip that lights up at night, light baton holstered on the back). Static parts are merged
per (bone, material): 63 meshes, ~34 shadow casters (on `low` quality only the big parts cast shadows).
Uses `materials` (`courier_jacket`, `skin`, `cloth_denim`, `leather*`, `scooter_paint`, `scooter_stripe`, `chrome`, `brass`,
`metal_dark`, `cloth_red`, ...) with fallbacks if the service is missing. Character space: +Z forward, +X = left; root at the feet.

## Controls (from `input`, only while `state.mode === 'playing'`)
| action | effect |
|---|---|
| `move` | camera-relative movement (camera = `game.camera`, so it works with any camera rig). Analog: < 55 % = walk, then up to run |
| `sprint` (held) | sprint (drains stamina; at 0 the player is exhausted until 30 stamina) |
| `jump` | jump (coyote time 0.12 s, jump buffer 0.15 s) |
| `dodge` | dodge roll in the input direction (i-frames ≈ 0.04–0.44 s, costs 24 stamina) |
| `attack` | 3-hit combo (slash, backhand, overhead slam finisher). Press during a swing to queue the next hit; 0.35 s grace after a swing |

`mount` / vehicles are handled by the vehicle system (see below).

## Service API (`game.get('player')`)
Objects / live values
- `object` – root `THREE.Group` (in `game.scene`); `position` – live `Vector3` (feet); `velocity` (Vector3); `yaw` (rad, 0 = +Z)
- `forward` – unit Vector3 facing (updated every frame; don't mutate)
- `headPosition` (world), `cameraTarget` (world point ~1.55 m above the feet, 1.35 m when seated) – use as the camera pivot
- `cameraHeight` (1.55, get/set)
- `weaponTip` – `Object3D` at the baton tip (`getWorldPosition` for trails/hits); `lantern` – `{pivot, glass, flame, light}`
- `rig` – `{root, body, bones, mats, eyes, meshes, lantern, bag, scarf, baton}`; `animator`; `cfg` (tuning constants)
- `hp`, `maxHp`, `stamina`, `maxStamina` (read from `game.state.player`), `onVehicle`, `vehicle`, `isDead`, `dead`,
  `invulnerable`, `isAttacking`, `isRolling`, `grounded`, `lanternLevel` (0..1, smoothed)
- `anim` – animation state for other systems (read-only):
  `{ state, group, speed, grounded, vy, yaw, turnRate, sprinting, lookYaw, lookPitch,
     attack: {active, index (0..2), combo (1..3), t (0..1), hitDone}, roll: {active, t, dir},
     hit: {t, dir, side}, land: {t, impact}, death: {t}, seat: {steer, boost}, phase }`
  - `state`: `idle | walk | run | sprint | jump | fall | land | roll | attack | hit | dead | seated`
  - `group`: base pose group `loco | air | roll | dead | seated`

Methods
- `setVisible(bool)`, `setControlEnabled(bool)` (cutscenes/menus; physics + animation keep running)
- `teleport(pos, yaw?)` – `pos` = Vector3 / `{x,y,z}`; snaps to ground if below it
- `sitOn(vehicle)` / `standUp()` – see Vehicles
- `damage(amount, source?)` → `true` if applied. Ignored while dead or invulnerable (0.75 s i-frames after a hit, roll
  i-frames, 1.5 s after respawn). `source` may be a Vector3, `{x,y,z}` or an object with `.position` – used for the hit-react
  direction and a small knock-back. Emits `player:damaged`; at 0 hp → death, emits `player:died`.
- `heal(n)` → amount actually healed; emits `player:healed {amount, hp}`
- `restoreStamina(n = all)`
- `respawn(pos?)` – full hp/stamina, at `pos` or `world.spawnPoints.player`; emits `player:respawn`
- `setLanternOverride(v | null)` – force the belt-lantern level (0..2), `null` = automatic (night / dark weather)

## Vehicles (contract with `vehicle`)
- The vehicle system calls `player.sitOn(vehicle)` when mounting and `player.standUp()` when dismounting
  (or emits `vehicle:mount {vehicle}` / `vehicle:dismount` – the player listens and does the same).
- Seat placement: `vehicle.seat` (an `Object3D` at the rider's pelvis/seat surface; +Z = forward) is preferred.
  Fallbacks: `vehicle.object|mesh|group|root` + `vehicle.seatOffset` (default `{x:0, y:0.78, z:-0.12}` local).
  The rider copies the seat's world position **and rotation** (so vehicle lean is inherited) every update and again on
  `renderer:beforeRender`, so there is no lag even though the vehicle updates after the player.
- Pose inputs read from the vehicle each frame: `vehicle.steer` (-1..1, + = left) and `vehicle.boosting` / `vehicle.boost`
  (bool) or `vehicle.boostAmount` (0..1).
- `standUp()` puts the player 0.85 m to the vehicle's left. Dying while seated ejects (`player:ejected`).
- While seated the controller ignores input, stamina regenerates and `state.player.onVehicle = true`.

## World integration
- Ground: `world.groundHeight(x, z)` (fallback 0). Each foot samples the ground for IK; the pelvis drops for the lower foot.
- Collisions: `world.resolveCollision(position, radius = 0.34, height = 1.8)` is called after each move; it may either mutate
  `position` in place or return a corrected `{x, z}`.
- Optional `world.surfaceAt(x, z)` → string, forwarded in footstep events (default `'stone'`).
- Spawn: `world.spawnPoints.player` (Vector3 / `{x,y,z}` / `{position, yaw}`); re-spawns when `service:world` appears.

## Camera
The player does not own the camera. While **no** `cameraRig` service exists it runs a simple fallback orbit camera
(mouse/stick look) so the game is playable/testable on its own; it switches off as soon as `cameraRig` is provided.

## game.state.player
`{ position {x,y,z}, yaw, hp, maxHp, stamina, maxStamina, onVehicle, dead, anim }` – written every frame.
`hp` / `maxHp` / `stamina` / `maxStamina` are authoritative in the state (progression may raise `maxHp`).

## Events
Emits
- `player:damaged {amount, source, hp, maxHp}`, `player:died {source, position}`, `player:healed {amount, hp}`
- `player:respawn {position}`, `player:seated {vehicle}`, `player:stood {vehicle}`, `player:ejected {vehicle}`
- `player:jump {position}`, `player:land {impact 0..1.4, position}`, `player:dodge {position, direction}`
- `player:footstep {side 0=L/1=R, position, strength, surface}`
- `player:swing {index, combo}` – a combo swing starts (wind-up)
- `player:attack {index, combo, finisher, position (chest height), forward, tip, damage (multiplier 1/1.1/1.8), reach (m), arc (deg)}`
  – the moment the swing connects. **Combat should resolve melee hits from this event** (cone `reach`/`arc` in front).
- `player:exhausted`, `player:noStamina`
- `sfx {name}`: `footstep` (+`surface`), `jump`, `land`, `roll`, `swing`, `swing_heavy`, `player_hurt`, `player_death`
- `vfx {type:'dust', position, amount}` (land, roll, sprint steps), `vfx {type:'impact', position, amount}` (slam)
- `camera:shake {strength, duration}` on the slam finisher

Listens
- `service:world` (respawn at spawn point), `game:new` (respawn, full hp), `game:load` (teleport to `state.player.position`)
- `vehicle:mount {vehicle}` / `vehicle:dismount`
- `player:damage {amount, source}`, `player:heal {amount}`, `player:respawnRequest {position?}` – event versions of the methods
- `renderer:beforeRender` (seat follow, fallback camera), `renderer:quality` (shadow casters)
- Reads `environment.nightFactor / lanternLevel / daylight / wind` (lantern light + scarf flutter).

Death: if there is no `director` service the player respawns automatically after 4.5 s; otherwise the director decides
(call `respawn()`).

## Animation overview
Base groups crossfade (snapshot blend) and overlays are layered on top:
- **loco**: procedural walk/run/sprint cycle (stride and stance ratio scale with speed, so the feet don't slide), 2-bone leg IK
  with heel-strike/toe-off roll and per-foot ground adaptation, pelvis bob/sway/twist, counter-swinging arms, sprint lean,
  acceleration lean, turn banking, idle breathing + weight shift + look-around after 5 s idle.
- **air** (jump tuck / fall flail), **roll** (full forward roll), **dead** (knees buckle → fall on the back), **seated** (scooter).
- Overlays: 3-hit attack combo keyframes (upper body), hit react (directional flinch), land squash (pelvis drop + body squash),
  jump stretch, head look toward the camera direction, eye blinks.
- Secondary motion: spring-driven bag, pendulum lantern, two-segment scarf (speed, acceleration, wind).
