# environment (order 15, service `environment`)

Files: `src/systems/environment.js`, `src/environment/sky.js` (sky dome shader), `src/environment/palette.js`
(time-of-day keyframes, phases, sun/moon maths), `src/environment/lanterns.js` (lantern pool + glow),
`src/environment/weather.js` (rain, splashes, wind leaves).

Owns: sky dome (gradient atmosphere, sun disk + glow, twilight band, fbm clouds, stars, milky way, moon),
key directional light (sun by day, moon by night) with shadows following the player (texel-snapped, pushed
ahead of the camera view), hemisphere + ambient fill, `scene.fog` (FogExp2, colour = sky horizon),
`scene.environment` (PMREM captured from the sky every few seconds when it changed; `scene.environmentIntensity`
follows the time of day), day–night clock, colour grade, weather and lanterns.

## Clock
- 24 h = `dayLength` real seconds (720 = 12 min) × `timeScale`. Uses game `dt`, so it stops while paused.
- Phases: `dawn` 5:00–7:00, `day` 7:00–17:30, `golden` 17:30–20:00, `night` 20:00–5:00. Sunrise 6:00, sunset 19:36.
- `day` increments when entering `dawn`. Starts at 10:00 on day 1 (or `game.state.time` if present).

## Service API (`game.get('environment')`)
Clock
- `hours` (0..24), `day`, `phase`, `phaseLabel` (German), `isNight`, `isDay` (day or golden)
- `daylight` 0..1 (sun height), `nightFactor` 0..1
- `timeScale` (get/set, 1 = normal; e.g. 120 for testing), `dayLength` (get/set seconds), `frozen` (get/set; stops the clock)
- `setTime(h, {silent=false, day})` – jump; emits `time:phase` if the phase changed (unless silent)
- `transitionTo(h, seconds=4)` → Promise – smooth fast-forward (always forwards), emits every crossed phase
- `skipTo('day'|'golden'|'night'|'dawn', seconds=0)` – jump/fast-forward to the start of a phase
- `sunDirection`, `moonDirection`, `lightDirection` (unit Vector3 *towards* the light; don't mutate)
- `sun` (DirectionalLight), `hemisphere`, `sky` (`{mesh, uniforms}`), `fogColor`, `skyColor`, `horizonColor`

Weather
- `setWeather(type, transitionSeconds=20)` – `'clear'|'cloudy'|'rain'|'storm'|'mist'|'windy'` (0 = instant)
- `weather`, `weatherLabel` (German), `weatherTypes`, `rain` 0..1, `mist` 0..1, `wetness` 0..1, `autoWeather` (get/set, default true:
  re-rolls every ~3.5 game hours, mostly sunny)
- `wind` – live object `{x, z, strength, gust, direction:{x,z}, angle}`; `x/z` = direction × strength (0..~1.3).
  Use it for foliage sway, flags, particles, cloth.
- Wet look: if the `materials` service has `setWetness(w)` it is called (0..1, steps of 0.05); otherwise scene
  `MeshStandardMaterial`s with roughness ≥ 0.25 get lower roughness + slightly darker colour (originals in
  `material.userData._envBaseRough/_envBaseColor`; opt out with `material.userData.noWet = true`).
- Storm: lightning via `renderer.flash`, then `sfx {name:'thunder'}` after a delay.

Lanterns (light budget: low 4 / medium 8 / high 12 real PointLights, no shadows)
- `addLantern(position, opts)` → handle. `opts`: `color` ('#ffb35a'), `intensity` (1), `radius` (1 = 18 m light range multiplier),
  `glowSize` (1.1 m), `flicker` (0.08), `alwaysOn` (false: ignores day/night), `castLight` (true; false = glow only),
  `enabled` (true), `userData`.
- Handle: `id`, `position` (Vector3; call `update()` after mutating, or `setPosition(v)`), `color`, `intensity`, `enabled`, `lit`,
  `setEnabled(b)`, `setIntensity(x)`, `setColor(c)`, `setPosition(v)`, `update()`, `remove()`.
- The nearest lit lanterns (to the camera) get real lights with smooth fade; all lanterns draw an instanced additive glow
  (one draw call). Lanterns turn on automatically around sunset (`lanternLevel` 0..1) and in dark weather.
- `removeLantern(h)`, `lanterns` (array), `lanternLevel`, `lightBudget`
- `lanternsNear(pos, radius=10, {includeUnlit})` – lit lanterns in range (e.g. Schatten targets / fear)
- `lightLevelAt(pos)` → ~0..2: daylight + nearby lanterns (Schatten fear light)
- Lantern meshes belong to the world; tie their emissive intensity to `environment.lanternLevel` (and `handle.enabled`).

Misc
- `setGradeDriven(bool)` – environment drives `renderer.setGrade` every ~1.6 s by blending the renderer's
  `gradePresets` by time of day + weather (it disables `renderer.options.autoPhaseGrade`). Turn off for cutscenes that
  own the grade. Partial grades from other systems (letterbox, fade, flash) keep working.
- `getState()` → `{hours, day, phase, weather, wetness, timeScale, wind}`

## game.state
- `state.time = {hours, day, phase}` (updated every frame)
- `state.weather = {type, wetness}`

## Events
Emits
- `time:phase {phase, prev, day, hours, label}` – on phase change, and once on `ready` (`prev: null`)
- `time:hour {hour, day, phase}` – every full game hour
- `time:day {day}` – new day (entering dawn)
- `weather:change {weather, prev, label, transition}`
- `environment:lightning {delay}` (thunder `sfx` follows after `delay` s), `sfx {name:'thunder', volume}`

Listens
- `ready` (initial phase event, mutes the renderer test scene's own sun/hemi, adds 6 demo lanterns while there is no world)
- `service:world` (removes demo lanterns), `renderer:quality`, `renderer:beforeRender` (sky + shadow camera follow)
- `environment:setTime {hours, day?, silent?}`, `environment:weather {weather, transition?}`
- `game:new` (day 1, 9:30, clear), `game:load` (restores `state.time` / `state.weather`)
