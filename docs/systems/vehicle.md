# vehicle (order 32, service `vehicle`)

Files: `src/systems/vehicle.js` (system + `Vehicle` service), `src/vehicle/model.js` (procedural scooter),
`src/vehicle/geom.js` (parametric shells, lathe/tube/extrude helpers, merge-by-material builder),
`src/vehicle/physics.js` (`ScooterPhysics`, `TUNING`), `src/vehicle/fx.js` (skid marks, fallback smoke, head/tail lights),
`src/vehicle/engineAudio.js` (fallback WebAudio 2-stroke engine), `src/vehicle/ramps.js` (stunt ramps),
`src/vehicle/catalog.js` (paints, parts, base stats – German names).

The Lichtkurier's vintage scooter (no brand): cream body with black twin side stripes on the cowls, diagonal stripes on the
front fender, black kick strips on the leg shield; curved leg shield (closed thin shell) with chrome edge beading, steering
column cover with horn grille and a sun emblem; teardrop side cowls with chrome mouldings, latch badges and engine louvres;
two-tone seat with grab handle; round chrome headlight on the handlebar nacelle, speedo, grips, levers, mirrors; trailing-link
front suspension with a coil spring + damper; drum brakes, 10" wheels with black tyres; spare wheel with a body-coloured
cover on the chrome rear carrier; chrome glovebox rack with a black duffle bag (like the reference photo); exhaust, engine
block, kick-start, centre stand (folds up while riding), tail light + plate. ~30 draw calls, all geometry merged per material.
Local space: +Z forward, +X = left, ground at y = 0.

Spawns at `world.spawnPoints.scooter` (Corso Aurelio pavement). While parked it registers a world box collider (tag
`scooter`) so pedestrians walk around it; it is removed while riding.

## Controls (only while mounted and `state.mode === 'playing'`)
| action | effect |
|---|---|
| `mount` (F / Y / △) | near the scooter (≤ 2.4 m, scooter slower than 3 m/s): mount. Mounted: dismount (above 5 m/s it brakes automatically and dismounts when slow). More than 28 m away: summons the scooter next to the player. |
| `move` y | throttle (up) / brake, then reverse (down) |
| `move` x | steering (speed-sensitive: full lock when slow, ~30 % at top speed) |
| `jump` (Space, held) | handbrake: drift when > 6.5 m/s and steering; burnout (throttle + handbrake when stopped) |
| `sprint` (Shift, held) | boost – drains the boost meter (+32 % top speed, ×1.7 acceleration); locked when empty until 18 % |
| KeyH | horn |

## Physics (arcade but weighty)
Bicycle-model yaw (wheelbase 1.2 m), strong lateral grip (low while drifting, part of the scrubbed lateral speed is kept as
forward speed), 4-gear CVT feel with shift dips, engine braking, rolling + air drag, surface from `world.surfaceAt`
(road smooth; pavement/plaza/alley cobble vibration; park/country slower with dust; water: heavy drag, splash, recovery after
1.6 s to the last safe spot). Gravity 21 m/s², terrain-following with take-off when the ground falls away faster than
gravity (ramps, bridge crests), landing impact → suspension compression + shake. Visual: lean into turns
(`-atan(v·ω/g)`, ≤ 0.58 rad), squat/dive pitch, spring-damper body bob, front fork compression, ground pitch from front/rear
samples, wheel spin (rear spins up in burnouts/drifts), steering wheel angle (counter-steer look while drifting).
Collision: 3 samples (front / rear / centre) through `world.resolveCollision(pos, r, out, {height:1.25, ignore})`, bounce
(restitution 0.28 above 2.5 m/s), scrub, yaw kick away from the wall; > 3.6 m/s = crash, > 9.5 m/s = hard crash (0.45 s stun).
Colliders whose top is below the scooter are ignored by the world (jump over bollards). Tuning: `TUNING` in physics.js.

Stunt ramps: up to 4 wooden kickers (4.4 × 2.5 × 1.1 m) are auto-placed where there is free run-up and landing space
(Piazza del Sole, Marktplatz, Stadtpark, countryside east of the Osttor). They only change the vehicle's ground height
(`vehicle.groundAt`), plus a low world collider (tag `ramp`) for pedestrians.

## Service API (`game.get('vehicle')`)
Objects / live values (read-only unless noted)
- `object` (root Group in `game.scene`), `seat` (Object3D: rider seat anchor, +Z forward – used by `player.sitOn`),
  `model` (`{root, chassis, body, steerYaw, frontWheel, rearWheel, stand, parts, exhaustTip, headlightAnchor, ...}`)
- `position` (Vector3, ground contact), `velocity` (Vector3, horizontal), `forward` (unit Vector3), `yaw` (0 = +Z),
  `cameraTarget` (Vector3 1.35 m above the scooter)
- `speed` (m/s), `speedKmh`, `forwardSpeed` (signed), `steer` (−1..1, + = left), `lean`, `rpm` (0..~1.15), `gear` (1..4), `throttle`
- `boosting`, `boostAmount` (0/1), `boostMeter` (0..1), `drifting`, `driftScore` (live), `driftAngle` (rad), `driftMultiplier` (1..5)
- `airborne`, `airTime`, `braking`, `mounted` / `onVehicle`, `engineOn`, `surface` (from `world.surfaceAt`, or `'ramp'`)
- `stats` `{topSpeed (m/s), accel (m/s²), handling, boost}` – effective values = `baseStats × (1 + part mods + upgrades)`
- `baseStats`, `upgrades` `{topSpeed, accel, handling, boost}` (fractions), `parts` `{slot: id}`, `paint`, `paintId`, `stripe`
- `catalog` → `{paints: [{id, name, color, stripe}], parts: {slot: [{id, name, desc, stats?}]}, baseStats}`
- `odometer` (m), `bestDrift`, `totalDrift`, `jumps`, `bestAir` (s), `rampList`, `phys` (`ScooterPhysics`), `lights`

Methods
- `mount()` / `dismount({force, ejected})` → bool; `canMount()`, `distanceToPlayer()`
- `teleport(pos, yaw?)`, `summon(pos?)` (next to the player), `spawnAtDefault()`, `horn()`
- Garage: `setPaint(hex | paintId, stripeHex?)`, `setStripe(hex)`, `setPart(slot, id)` → bool, `getPart(slot)`.
  Slots: `exhaust` (standard/sport/racing – visual, sound pitch, stats), `wheels` (steel = body colour / chrome / gold),
  `seat` (classic two-tone / sport / tan), `rack` (bag / crate / none), `lights` (classic / bright = stronger beam / amber),
  `mirrors` (round / tall / none), `engine` (stock / tuned / race – stats only).
- Progression: `upgrade(stat, amount = 0.1)` (adds a fraction), `setUpgrade(stat, fraction)`, `setStats({topSpeed, ...})` (absolute base)
- `groundAt(x, z)` (world ground incl. ramps), `load(stateVehicle)`, `reset()`

## Events
Emits
- `vehicle:mount {vehicle}`, `vehicle:dismount {vehicle, ejected}`
- `vehicle:drift {score, time, boostBonus, best, position}` – successful drift (score ≥ 40; also refills up to 35 % boost)
- `vehicle:driftStart {dir}`, `vehicle:driftFail {score}` (crash / hard landing / water during a drift)
- `vehicle:crash {speed, position, normal:{x,z}, collider, hard}`
- `vehicle:ram {target, kind:'enemy'|'world', speed, damage?, position, velocity, forward?, collider?}` – enemies: the scooter
  front hits an entry of `enemies.getAll()` / `.list` / `.active` / `.enemies` (needs `.position`, optional `.radius`; skips
  `dead`, `alive === false`, `hp <= 0`; 0.6 s cooldown per target; `damage` = speed × 3.5 (× 5 boosting)). World: on every crash.
- `vehicle:sweep {position, forward, velocity, speed, radius: 0.9}` – every 50 ms while riding > 3 m/s (front bumper sphere):
  use it for your own hit tests (NPCs jumping aside, pickups, enemies with custom lists).
- `vehicle:boost {active, meter}`, `vehicle:boostEmpty`, `vehicle:takeoff {speed, vy}`, `vehicle:land {impact, airTime, position}`,
  `vehicle:jump {airTime, speed, score, position}` (air time > 0.35 s), `vehicle:horn {position}`,
  `vehicle:engine {rpm, throttle, on, speed, boost, gear, drifting, position}` (10 Hz while the engine runs),
  `vehicle:paint {color, stripe, id}`, `vehicle:part {slot, id, part}`, `vehicle:stats {stats}`, `vehicle:summon`, `vehicle:recovered`
- `ui:prompt {id: 'vehicle', text: '[F] Aufsteigen', visible, action: 'mount', position}` when the mount prompt appears / hides
- `ui:notify` ("Roller herbeigerufen", "Roller aus dem Fluss geborgen", "Drift verpatzt!")
- `camera:shake {strength, duration}` on enemy rams (the camera rig already reacts to `vehicle:crash/boost/jump/land` itself),
  `input:rumble` (landing; input already rumbles on `vehicle:crash` / `vehicle:mount`), `renderer.flash` on hard crashes
- `sfx {name, position, volume}`: `scooter_start`, `scooter_stop`, `scooter_shift` (+`gear`), `scooter_horn` (only when the
  fallback engine synth is not active), `scooter_land`, `scooter_summon`, `tire_screech`, `boost_start`, `boost_empty`, `crash`,
  `crash_hard`, `scrape`, `splash`, `ram_hit`
- `vfx {type, position, ...}`: `exhaust {velocity, amount, boost}`, `tireSmoke {velocity, amount}`, `dust {amount}`,
  `sparks {normal, amount}`, `impact {amount}`, `splash {amount}`, `boostFlame {direction}`.
  While **no** `vfx` service exists, exhaust and tyre smoke are drawn by a small built-in particle system instead.
  Tyre skid marks (rear on drift/burnout/hard braking, front on hard braking) are always drawn by the vehicle (one draw call, 40 s fade).

Listens
- `vehicle:setPaint {color|id, stripe?}`, `vehicle:setPart {slot, id}`, `vehicle:upgrade {stat, amount | fraction}`,
  `vehicle:requestMount`, `vehicle:requestDismount {force?}`, `vehicle:requestSummon {position?}`
- `player:ejected` (rider died), `game:new` (reset garage + spawn), `game:load` (restores `state.vehicle`), `service:world`, `mode`

## Engine sound
Each frame the vehicle calls the audio service's engine API if present: `audio.setEngine(params)`, else `audio.engine.set(params)`
or `audio.engine.update(params)`, with `params = {rpm, throttle, on, speed, boost, gear, drifting, airborne, position, pitchMul, exhaust}`.
Without such an API a built-in WebAudio 2-stroke synth (sawtooth + sub, putt-putt AM, resonant low-pass, exhaust hiss) is
created on the first mount (a user gesture) and routed to `audio.sfxBus | sfxGain | master` when they share its AudioContext,
else to its own context. The horn uses the synth too.

## Lights
SpotLight headlight (always in the scene, intensity driven by `environment.nightFactor` / `lanternLevel`; casts shadows only on
`high` quality at night), soft additive light cone, lens/tail glow sprites (faded when the lamp faces away from the camera),
brake light glow on braking/handbrake. The `lights` part `bright` makes the beam ~1.6× stronger (for the night fights).

## game.state.vehicle
`{paint, paintId, stripe, parts, upgrades, baseStats, stats, position {x,y,z}, yaw, mounted, speed, speedKmh, boost (meter 0..1),
boosting, drifting, driftScore, driftMultiplier, airborne, gear, rpm, odometer, bestDrift, totalDrift, jumps, bestAir}` –
updated every frame (HUD reads it); `load()` restores paint, parts, upgrades, stats, position and records.

## Notes
- The player system seats the rider via `vehicle.seat` and reads `steer` / `boosting` for the riding pose.
- The camera rig reads `object`, `forward`, `speed`, `stats.topSpeed`, `boosting`, `drifting` from `player.vehicle`.
