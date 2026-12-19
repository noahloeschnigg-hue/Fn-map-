# camera (order 40, service `cameraRig`)

Files: `src/systems/camera.js` (system + `CameraRig` service), `src/camera/math.js` (damping, springs, angle helpers),
`src/camera/noise.js` (Perlin 1D), `src/camera/shake.js` (trauma shaker), `src/camera/attract.js` (menu attract shots),
`src/camera/photo.js` (photo mode, DoF, filters, PNG export).

Owns `game.camera` position / rotation / fov every frame (the renderer only sets `aspect`). While `cameraRig` exists the
player / world / renderer fallback cameras switch off.

## Camera modes (`rig.mode`, `state.camera.mode`)
| mode | when | behaviour |
|---|---|---|
| `menu` | `state.mode === 'menu'` (or no player service) | attract loop: Corso Aurelio → Piazza del Sole → Glockenturm → Caffè Aurora → Ponte Vecchio, 12–16 s each, soft black fade cuts (`renderer.fade`), uses `rawDt` |
| `foot` | player on foot | over-the-right-shoulder orbit (dist 4.3 m, shoulder 0.58 m), mouse/stick look, pitch −0.62..1.2 rad, aim (`aim` held) zooms to 2.25 m / −13° FOV, sprint pulls back + FOV +7°, auto-recenter behind the player while moving (gamepad after 1.1 s idle, mouse after 2.4 s, gentle) |
| `scooter` | `player.vehicle` set | low chase cam following the heading with lag (more lag while drifting → shows the drift angle), small look-ahead, dist grows with speed/boost, FOV kick (+13° speed, +9° boost), roll into turns (yaw-rate based, ≤ 0.1 rad), free look springs back after 1 s, cobblestone/speed rumble |
| `dead` | `player.isDead` | slow orbit, pulls up and back |
| `cinematic` | `cinematic()` active | scripted shot, blends in/out |
| `photo` | photo mode | free-fly camera, game paused |

Mode changes blend smoothly (all damping lambdas ramp up over 0.9 s); menu → gameplay snaps behind the player.
Collision: three rays (centre + sides) from the shoulder anchor through `world.raycastBlocking` (thin props such as lamps,
bollards, planters, trees, signs, benches and scooters are ignored), snap in fast / ease out slowly; the shoulder offset
shrinks next to walls; camera stays ≥ 0.3 m above ground / water. Gameplay camera holds still while paused in `playing`
(pause menu), settles with `rawDt` during boot/menus.

## Service API (`game.get('cameraRig')`)
Juice
- `shake(amount = 0.3, duration = 0)` – add trauma 0..1 (shake = trauma², Perlin noise on yaw/pitch/roll + position);
  `duration` holds at least that trauma for N seconds.
- `shakeAt(position, amount = 0.5, radius = 25)` – distance-attenuated shake.
- `hitStop(ms = 70, scale = 0.04)` – briefly sets `game.timeScale` to `scale` (real-time timer).
- `slowMo(scale = 0.3, duration = 1.2, {easeIn = 0.12, easeOut = 0.45})`, `cancelSlowMo()`.
  Time-scale effects multiply on top of whatever base `game.timeScale` other systems set; `state.timeScaleFx` = current factor.
- `fovPunch(deg = 6)` – springy FOV kick; `kickPitch(rad = 0.03)` – springy pitch kick (recoil / impacts).
- `dip` (Spring) – vertical bump, e.g. `rig.dip.impulse(-1)`.
- `shaker` – the `Shaker` (`trauma`, `intensity`, `setContinuous(key, amount)` for persistent rumble, `clear()`).

Targeting / control
- `lockOn(target)` / `clearLockOn()` / `locked` – target: Object3D, Vector3, `{x,y,z}`, or object with `.position`/`.object`/`.mesh`
  (enemy objects). Auto-releases when the target has `dead`/`isDead`/`removed`/`alive === false`/`hp <= 0`, or is > 45 m away.
  Optional `target.height` frames the target's chest.
- `cinematic({position, target, fov, duration, letterbox, blend = 0.8})` → Promise (resolves when finished).
  `position` / `target` may be vectors, objects or functions `(t 0..1, out) => Vector3`. `duration: 0` = until `clearCinematic()`.
- `snap()` – instantly re-place behind the player (teleports, respawns). `setOrbit(yaw, pitch)` (yaw = camera rotation.y;
  behind the player = `player.yaw + Math.PI`; pitch + = looking down). `getForward(out)` – flat look direction.
- `yaw`, `pitch`, `mode`, `position` (final position before shake), `forward`, `enabled` (false = rig stops writing the camera).

Photo mode
- `enterPhotoMode()` (only while `mode === 'playing'`), `exitPhotoMode()`, `togglePhotoMode()`, `photoMode` (bool),
  `screenshot()` → PNG data URL and triggers a download (`vespera-foto-YYYYMMDD-HHMMSS.png`).
- Pauses via `game.paused = true` (mode stays `playing`, so no pause menu), disables player control, emits `ui:hide`,
  builds its own overlay (`#ui > .vx-photo`, German). The `pause`/`back` press is consumed while in photo mode.
- Controls: WASD fly, Space/R up, C/Ctrl down, Shift fast, Alt slow, mouse look, wheel or +/− zoom (15–100°, shown as mm),
  Q/E roll (X reset), F depth of field (Aus/Leicht/Mittel/Stark, BokehPass; auto-focus on the player, Z/T manual, U auto),
  V filter (Natürlich, Goldene Stunde, Vintage 1962, Noir, Blaue Stunde, Postkarte via `renderer.setGrade`, restored on exit),
  G rule-of-thirds grid, H hide panel, Enter/LMB photo, P/Esc/Backspace exit.
  Gamepad: sticks move/look, LT/RT down/up, LB/RB roll, D-pad ↑↓ zoom, A photo, B exit, Y DoF, X filter, View panel.
- Free camera is limited to 45 m from where photo mode was entered, ≤ 60 m above ground, and pushed out of colliders.

Settings (persisted in `localStorage['vespera.camera.v1']`)
- `getSettings()`, `setSetting(key, value)`, `resetSettings()`. Keys: `shake` (1, 0 = off), `fov` (60, on-foot base FOV),
  `distance` (1, follow distance multiplier), `autoCenter` (true), `fovKick` (1), `roll` (1, scooter roll).

## Vehicle contract (read, duck-typed, from `player.vehicle`)
`object|mesh|group|root` (Object3D) or `position`; `forward` (Vector3, +Z = forward; else from the object's rotation; also
`physics.forward`); `speed` (m/s, signed) or `physics.speed` or `velocity`; `maxSpeed|topSpeed|stats.topSpeed` (default 20);
`boosting` / `boost === true` / `boostAmount > 0.1`; `drifting` / `isDrifting`.

## game.state
`state.camera = {mode, fov, photo, locked, yaw}`, `state.photoMode` (bool), `state.timeScaleFx` (hit-stop/slow-mo factor).

## Events
Emits
- `camera:mode {mode, prev}`, `camera:shot {id, name, index}` (attract shot changed – UI may show the place name)
- `camera:locked {target}`, `camera:unlocked`, `camera:cinematic {active}`, `camera:settings {key, value, settings}`
- `ui:hide {source:'photo', hidden:true}` / `ui:show {source:'photo', hidden:false}`
- `photo:enter`, `photo:exit`, `photo:taken {name, dataUrl}`
- `sfx {name}`: `photo_open`, `photo_close`, `camera_shutter`

Listens (requests)
- `camera:shake {strength|amount|trauma, duration?, position?, radius?}`, `camera:hitStop {ms, scale}`,
  `camera:slowMo {scale, duration, easeIn, easeOut}`, `camera:fovPunch {amount}`, `camera:lockOn {target}`, `camera:lockOff`,
  `camera:photo {active?}` (toggle without `active`), `camera:snap`, `camera:cinematic:play {...cinematic opts}`, `camera:cinematic:stop`

Listens (automatic juice)
- `player:damaged` (shake by amount + pitch kick), `player:land {impact}` (dip + shake), `player:died` (shake + slow-mo),
  `player:respawn` (snap), `player:dodge` (FOV punch), `player:attack {finisher}` (kick)
- `combat:hit {crit}` (shake + 32 ms / crit 75 ms hit-stop, throttled), `combat:kill` (shake + 55 ms hit-stop)
- `vehicle:crash {speed}` (shake, kick, hit-stop > 10 m/s), `vehicle:mount`/`dismount` (tiny shake), `vehicle:boost` (FOV punch),
  `vehicle:jump`, `vehicle:land {impact}`
- `boss:spawn` (sustained shake), `boss:defeated` (slow-mo), `environment:lightning`, `vfx {type:'explosion'|'shockwave'|'flare_burst', position}`
- `mode` (leaves photo mode), `game:new`, `game:load` (snap)
- Input actions: `photo` (toggle), `aim` (zoom), `look`, plus raw codes in photo mode.
