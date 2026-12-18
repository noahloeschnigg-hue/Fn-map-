# renderer (order 0, service `renderer`)

Files: `src/systems/renderer.js`, `src/renderer/GradeShader.js`, `src/renderer/quality.js`, `src/renderer/testScene.js`.

Sets in `init`: `game.renderer` (THREE.WebGLRenderer), `game.scene` (THREE.Scene, default background `#d9c2a0`),
`game.camera` (PerspectiveCamera fov 60, near 0.1, far 1500; added to the scene so camera children render).
The camera rig (`cameraRig`) owns camera position/fov; the renderer only updates `aspect` on resize.

Renderer settings: sRGB output, `ACESFilmicToneMapping`, shadows on with `PCFShadowMap`
(three r187 removed `PCFSoftShadowMap`; PCF is now the soft Vogel-disk filter and honours `light.shadow.radius`).

## Pipeline
`RenderPass → [addPass(…, 'hdr')] → UnrealBloomPass → OutputPass (ACES + sRGB) → Grade ShaderPass → [addPass(…, 'post')] → SMAAPass (optional)`

Composer targets are HalfFloat with MSAA (samples per quality). The grade pass works in display space:
chromatic aberration, tint, lift/gamma/gain, split toning, contrast, saturation/vibrance, edge flash, vignette,
fade, letterbox bars, animated film grain (also dithers banding).

Rendering happens on the core `frame` event (after all systems updated). Don't call `gl.render` yourself.

## Quality presets
| | low | medium | high |
|---|---|---|---|
| pixel ratio cap | 1.0 | 1.5 | 2.0 |
| shadow map (directional; point/spot = /4) | 1024 | 2048 | 4096 |
| MSAA samples | 0 | 2 | 4 |
| bloom | off | on | on |
| chromatic aberration | off | on | on |
| SMAA | – | – | optional (`setOption('smaa', true)`) |

Auto-detect from GPU string / device hints (software GL → low). Choice persisted in localStorage `vespera.renderer.quality`.
Dynamic resolution (default on): render scale drops to the preset's `minRenderScale` when fps < 45, recovers when > 57.
In `auto` mode, sustained < 28 fps at minimum scale steps the quality down one level.

## Service API (`game.get('renderer')`)
- `quality` → `'low'|'medium'|'high'`; `qualityMode` → `'auto'` or a level; `levels`; `preset` (copy of preset object)
- `setQuality(level)` – `'low'|'medium'|'high'|'auto'`
- `setOption(key, value)` – `smaa`, `dynamicResolution`, `autoPhaseGrade`, `damageFlash`, `bloom` (true/false/null = follow preset); `options` (read)
- `setGrade(params, duration = 0)` – partial update, tweened over `duration` seconds (real time). Params:
  `exposure` (renderer.toneMappingExposure), `saturation`, `vibrance`, `contrast`, `tint`, `lift`, `gamma`, `gain`,
  `shadowTint`, `highlightTint` (additive, small values like `[0.02,0.01,0]`), `vignette` (0..1), `vignetteSoftness`,
  `vignetteColor`, `grain` (~0.03), `chromatic` (px at corners, ~1–2), `bloomStrength`, `bloomRadius`, `bloomThreshold`
  (linear HDR luminance), `letterbox` (0..1), `fade` (0..1), `fadeColor`.
  Colours accept `[r,g,b]`, hex number/string, `THREE.Color`, `{x,y,z}`.
- `getGrade()` – copy of current (or tween target) grade
- `gradePresets` – `{day, golden, dusk, night, dawn}`; `applyGradePreset(name, duration = 3)`
- `flash(color = '#ff2a10', strength = 0.45, duration = 0.4)` – edge-weighted screen flash
- `setLetterbox(amount, duration = 0.6)`, `fade(amount, color = '#000', duration = 0.6)`
- `addPass(pass, stage = 'hdr'|'post')`, `removePass(pass)`; `composer`, `passes` `{renderPass, bloom, output, grade, smaa}`
- `registerShadowLight(light, {extent, near, far, bias, normalBias, radius, maxMapSize, castShadow})` – applies
  quality-dependent map size / radius and keeps it in sync when quality changes; `unregisterShadowLight(light)`; `shadowMapSize`
- `anisotropy` – recommended texture anisotropy for the current quality
- `stats` → `{fps, frameMs, drawCalls, triangles, geometries, textures, programs, pixelRatio, renderScale, quality}`
  (draw calls include post-processing passes)
- `size` → `{width, height, pixelRatio, renderScale}`; `gpu` (GPU string)
- `resize()`, `render()`, `screenshot(type = 'image/png', quality)` → data URL (photo mode), `compile()` (precompile shaders)
- `gl`/`three`, `scene`, `camera`, `domElement` (canvas, id `vespera-canvas`)

## Events
Emits:
- `renderer:quality {quality, mode, preset}` – on ready and every quality change
- `renderer:resize {width, height, pixelRatio}`
- `renderer:beforeRender {raw}`, `renderer:afterRender {raw}` – around each composer render

Listens:
- `frame` – render
- `ready` – adds a temporary test scene (ground, blocks, lights) only if no `world` service exists
- `service:world` – removes the test scene
- `time:phase {phase}` – if `options.autoPhaseGrade` (default true), tweens to the matching grade preset.
  Environment: if you drive the grade yourself every frame, call `setOption('autoPhaseGrade', false)`.
- `player:damaged {amount}` – red edge flash if `options.damageFlash`
- `renderer:flash {color, strength, duration}` – same as `flash()`
- `renderer:grade {preset, duration}` or `{grade:{…}, duration}` – same as `applyGradePreset` / `setGrade`

## Notes for other systems
- Use `renderer.quality` / `renderer:quality` to scale particle counts, draw distance, instancing density.
- Lights casting shadows: call `registerShadowLight` (otherwise set `castShadow` yourself).
- Emissive materials with intensity > 1 (or colours > `bloomThreshold`) bloom; keep lanterns ~2–6 emissiveIntensity.
