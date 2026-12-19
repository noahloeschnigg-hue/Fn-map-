# enemies (order 50, service `enemies`)

Files: `src/systems/enemies.js` (system, `EnemyManager`, night/wave director, service, fallback boss bar),
`src/enemies/types.js` (stats, difficulty + night scaling), `src/enemies/models.js` (procedural part geometry),
`src/enemies/batches.js` (instanced rendering), `src/enemies/anim.js` (procedural animation → instance matrices),
`src/enemies/ai.js` (enemy records, steering, state machines), `src/enemies/boss.js` (Der Nachtkönig),
`src/enemies/nav.js` (flow field, spatial hash, A* queue), `src/enemies/light.js` (what they fear),
`src/enemies/projectiles.js`, `src/enemies/fx.js` (wisps, ground decals, telegraphs, distortion columns, orbs),
`src/enemies/waves.js` (wave composition).

## The Schatten
Shadow creatures that only exist at night: they rise out of a swirling dark pool (dissolve shader + distortion column +
smoke + sparks) and burn away in orange embers at dawn. Dark iridescent bodies (`materials.create('shadow' | 'shadow_boss')`
patched for per-instance dissolve/hit flash), HDR glowing eyes (bloom), wispy smoke trails.

| id | name | role |
|---|---|---|
| `kriecher` | Kriecher | small fast six-legged swarmers, surround the player, telegraphed lunge bite |
| `waechter` | Wächter | slow tank, **frontal shield** (absorbs 85 % of frontal non-light damage until broken; break = stagger), overhead slam with a red ground telegraph + shockwave |
| `spucker` | Spucker | ranged: keeps 9–15 m, strafes, charges (glowing throat, gathering sparks) and spits homing shadow bolts |
| `flatterer` | Flatterer | flies 5–8 m up, circles the player, screech + ground telegraph, then dives |
| `lampenfresser` | Lampenfresser | ignores the player and walks to the nearest lit town lantern, drains it (light stream into its maw) and switches it off. Fights back when provoked. Killing it relights every lantern it ate. |
| `nachtkoenig` | Der Nachtkönig | boss of every 5th night (see below) |

Rendering: one `InstancedMesh` per (type, body part) + one shared eye batch, so a type costs 2–6 draw calls no matter how
many are alive. Pools sized per type (`TYPES[id].capacity`). Alive cap: low 26 / medium 40 / high 56 (boss excluded).

## AI
State machines: `rise → chase | wander | seek | circle → attack (wind-up → strike → recover) → …`, plus `flee`
(light), `stagger` (damage threshold, shield break, combat stun / strong knockback), `eat` (Lampenfresser), `dying`.
Navigation: one Dijkstra **flow field** over `world.navGrid` toward the player (121×121 cells, rebuilt ≤ every 0.35 s)
for all chasers, direct steering with line of sight, `world.findPath` (≤ 2 per frame) for other goals. Separation via
a spatial hash, collisions via `world.resolveCollision`. Melee attackers are limited to 4 at once (2 divers).
Fear of light: combat beam (polled from `combat.beam`), flares (`combat.flares` / `combat:flare` / `combat:scare` /
`vfx flare_burst`), the scooter headlight at night, combat `status.scared` → flee; town lanterns push them away
(steering), except Lampenfresser / Flatterer. Light also destroys Spucker bolts.

## Der Nachtkönig (boss)
Spawns 12 s into every 5th night near the player. 3 phases (66 % / 33 %): each transition = invulnerable roar,
shockwave and summons; emits `boss:phase`. Attacks (all telegraphed with ground decals): Schattenschlag (area slam,
phase 3 adds an outer ring), Schattensalve (bolt fans), Beschwörung (summons Kriecher → Spucker/Flatterer/Wächter),
Dornenregen (falling spikes on red circles, phase 2+), Schattensprung (line dash, phase 2+), Abtauchen (sinks and erupts
next to the player, phase 3). Strong light builds stagger; while staggered he takes +50 % damage. If he is still alive at
dawn he withdraws (`boss:fled`). Summoned minions die with him.

Boss object (also the `boss:spawn` payload's `boss`): the enemy record with `name` ("Der Nachtkönig"), `title`
("Herrscher der Langen Nacht"), `hp`, `maxHp`, `phase` (1..3), `phases` (3), `isBoss`, `position`. Read `hp` live.
`game.state.enemies.boss` mirrors `{name, title, hp, maxHp, phase}`. Without a `ui` service a small fallback boss bar is
drawn into `game.ui`.

## Nights and waves
- Starts automatically 2.5 s after `time:phase {phase:'night'}` (night number = `environment.day`), or when
  `startNight(n)` / `night:start {night}` / `enemies:startNight` is called (idempotent per night).
- Ends on `time:phase` `dawn`/`day`, `night:end`, `endNight()`: everything burns away, projectiles vanish, extinguished
  lanterns relight one by one. Without an environment service the night ends when all waves are cleared.
- Waves: `3 + (n-1)/2` (max 7) waves ~22–40 s apart (sooner when the town is quiet), point budget
  `(5 + 2.4n + 2.2w) × difficulty`. Unlocks: Kriecher n1, Lampenfresser n1 w2, Spucker n2, Flatterer n2 w3, Wächter n3.
  After the scripted waves a smaller trickle continues until dawn. Boss nights halve the waves.
- Spawns prefer `world.spawnPoints.enemyLairs` 20–55 m from the player and out of the camera view.
- Scaling: per night hp +12 %, damage +7 %, rewards +8 %. Difficulty from `state.difficulty` (or
  `state.settings.difficulty`): `'leicht'|'normal'|'schwer'|'albtraum'` (English names too) or a number (1 = normal).

## Service API (`game.get('enemies')`)
- `spawn(type, pos?, opts?)` → enemy (or null when delayed / capped). `pos` `{x,y,z}` (omit = automatic lair spawn).
  `opts`: `{delay (s), force (ignore cap), summoned, hp}`.
- `spawnAround(type, n = 5, radius = 14)` → enemies around the player (debug / scripted).
- `startNight(n)`, `endNight(survived = true)`, `night` → `{active, n, wave, waves, boss, bossSpawned, …}`
- `clear()` (instant remove), `dissolveAll(burn = true)`
- `alive()` / `getAll()` / `list` / `active` → alive enemies (array copy); `count()`; `kills`; `boss` (alive boss or null)
- `query(pos, radius)`, `nearest(pos, maxDist?, filter?)`
- `damage(enemy, amount, info?)` / `enemy.damage(amount, info?)` → bool. `info`: `{kind|source, type:'light'|'physical',
  from|attacker|position (attacker position, for the shield), ignoreShield, crit}`. Routed through `combat.damage` when the
  enemy is registered there (numbers, crits, events), otherwise applied directly.
- `kill(enemy, info?)`
- Light: `applyLight({position, direction?, radius|range, angle?, intensity = 3, duration = 0.25, follow?})`,
  `setBeam({active, origin, direction|dir, range|length, angle})`, `lightAt(pos)` → `{level, dx, dz}`
- Lanterns: `extinguished` (handles), `relightLantern(handle)`, `relightAll()`
- `fireProjectile(from, to, {speed, damage, owner, color:[r,g,b], radius, homing, life, gravity, splash})`, `projectiles`
- `types` (definitions), `typeIds`, `manager` (internal, debugging)

## Enemy record (also what combat sees)
`{id, type, name, isEnemy: true, isBoss, team: 'enemy', faction: 'schatten', alive, dead, hp, maxHp, shield, shieldMax,
position (Vector3, feet), velocity, yaw, radius, height, scale, state, xp, money, resist {light, physical}, rammable,
damage(), onHit(info), onDeath(payload), applyKnockback(vec3)}`.
Shadow creatures take ×1.35 light damage; Wächter take ×0.8 physical. Flyers are only `rammable` when low.

## Combat integration
Every enemy is registered with `combat.register(e)` (or `addDamageable/addTarget`) on spawn, unregistered on death.
The combat system damages it (melee, beam, flares, rams); `onHit` applies shield/boss modifiers and reactions (flash,
sparks, stagger, provocation), `onDeath` starts the dissolve and rewards; `applyKnockback` turns knockback into velocity.
`status.stunned` → stagger, `status.scared` + `scaredFrom` → flee, `status.burning` → embers, `inLight` → sizzle flicker.
Player damage goes through `combat.damagePlayer(amount, source)` (perfect-dodge support), else `player.damage`.
Without a combat service the enemies resolve `player:attack` (cone `reach`/`arc`, 22 × `damage`) and `vehicle:ram`
themselves (de-duplicated: only if nothing else damaged the target since the event).

## Rewards
On death (one frame later): `combat:kill {target, enemy, type, position, xp, money, boss, source:'enemies'}` — only if the
combat system did not already emit it — and always `enemy:killed {…same}`. Money: `progression.addMoney(amount, 'Schatten')`
(or `earn`); without progression `state.money += …` + `money:change`; XP without progression: `state.xp += …` + `xp:gain`
(with progression XP is expected to come from `combat:kill.xp`). Set `progression.handlesEnemyRewards = true` to let
progression award everything from `enemy:killed`.

## Events
Emits
- `enemy:spawn {enemy, type, position}`, `enemy:killed {…}`, `combat:kill {…}` (see Rewards), `enemy:attackHit {enemy, amount, position, knock}`
- `enemy:shieldBreak {enemy, position}`, `enemy:lanternAttack {enemy, lantern, position}`, `enemy:lanternOut {lantern, enemy, position, total}`,
  `enemy:lanternRelit {lantern, position, total}`
- `boss:spawn {boss, name, title, hp, maxHp, phases}`, `boss:phase {boss, phase}`, `boss:defeated {boss, night, xp, money}`, `boss:fled {night}`
- `enemies:nightStart {night, boss, waves}`, `enemies:wave {night, wave, waves, count, types}`, `enemies:nightEnd {night, survived, kills, lanternsOut, bossDefeated}`
- `night:start {night, source:'enemies'}` / `night:end {night, survived, source:'enemies'}` — only while no `director` service exists
- `ui:notify {text, kind}` (German: "Nacht 3 – die Schatten erwachen", "Welle 2/5", "Eine Laterne ist erloschen! (4)",
  "Der Nachtkönig erhebt sich!", "Schild gebrochen!", …; kinds `night|wave|boss|warning|success|combat`)
- `camera:shake {strength, duration, position?, radius?}`, `renderer:flash {color, strength, duration}`
- `vfx {type: 'shockwave'|'impact'|'smoke'|'shadowDeath', position, …}` (own particles are always drawn too)
- `sfx {name, position, volume}`: `shadow_spawn`, `shadow_growl`, `shadow_screech`, `shadow_hiss`, `shadow_attack`, `shadow_claw`,
  `shadow_roar`, `shadow_slam`, `shadow_spit`, `shadow_dive`, `shadow_impact`, `shadow_hurt`, `shadow_death`, `shield_block`,
  `shield_break`, `lantern_drain`, `lantern_out`, `night_start`, `boss_night`, `boss_spawn`, `boss_roar`, `boss_charge`, `boss_cast`,
  `boss_volley`, `boss_summon`, `boss_slam`, `boss_dash`, `boss_sink`, `boss_emerge`, `boss_stagger`, `boss_death`

Listens
- `time:phase`, `night:start`, `night:end`, `game:new`, `game:load`, `ready`, `service:world`, `service:combat`, `renderer:quality`
- `combat:hit`, `combat:kill`, `combat:beam`, `combat:flare`, `combat:scare`, `vfx {type:'flare_burst'}`, `player:attack`, `vehicle:ram`
- Requests: `enemies:spawn {type, position, delay?, force?}`, `enemies:clear`, `enemies:startNight {night}`, `enemies:endNight`,
  `enemies:light {position, radius, …}`

## game.state
`state.enemies = {active, night, wave, waves, alive, kills, killsTonight, lanternsOut, boss: {name, title, hp, maxHp, phase} | null}`
(updated every frame); `state.night` is set to the current night number by `startNight`.

## Notes / known limits
- Extinguished lanterns switch off their environment light + glow; the world's lamp-glass mesh is owned by the world.
- Debug: `__game.get('enemies').spawnAround('waechter', 3)`, `.startNight(5)` (boss night), `.manager` for internals.
