# materials (order 8, service `materials`)

Files: `src/systems/materials.js`, `src/materials/canvas.js` (noise/blur/normal helpers),
`src/materials/textures.js` (texture generators), `src/materials/shaders.js` (shader patches),
`src/materials/library.js` (definitions + `MaterialLibrary` service).

Everything is procedural (canvas 2D + float fields) and **lazy**: a texture set / material is generated the first
time it is requested and then cached and shared. Each texture set = sRGB colour `map`, tangent-space `normalMap`
(from a height field, Sobel) and a packed **ORM** texture (R = cavity AO, G = roughness, B = metalness)
used as `roughnessMap` / `aoMap` / `metalnessMap`. All ground/wall textures tile seamlessly.

Texture resolution per quality: low 256, medium 512, high 1024 (× per-texture scale: big surfaces 1, props 0.5,
paint/skin 0.25). Typical generation cost at medium: 5–100 ms per texture (cobblestone is the most expensive).

```js
const M = game.get('materials');
mesh.material = M.get('cobblestone');            // shared material: do NOT mutate
M.variant('car_paint', { color: '#8a2a20' });     // cached shared variant with overrides
const mat = M.create('shadow');                   // new owned instance (dispose it yourself)
M.texture('cobblestone');                         // colour map; M.texture('cobblestone', 'normalMap' | 'ormMap')
M.meters('cobblestone');                          // 2 -> one texture tile covers 2 m: set UVs = worldPos / 2
await M.preload(['cobblestone', 'plaster_cream']); // optional: generate ahead with yielding
```

## UVs
Shared textures can't have per-mesh `repeat`, so **generate UVs in world metres / `M.meters(name)`**.
Single-unit textures (`window`, `window_lit`, `shutter_*`, `door_*`, `olive_leaves`) map the whole 0..1 UV range to
one object: window ≈ 1 × 1.6 m quad, shutter ≈ 0.5 × 1.6 m, door ≈ 1.2 × 2.4 m, leaf card any size
(alpha-cut, DoubleSide; use several crossed cards per tree crown).

## Materials (`M.list()`)
| group | names |
|---|---|
| ground | `cobblestone` (grey worn pavers + gaps + leaf debris, 2 m), `cobble_border` (granite curb, 1 m), `asphalt` (4 m), `soil` (1 m), `road_marking` |
| facades | `plaster`, `plaster_cream`, `plaster_ochre`, `plaster_salmon`, `plaster_yellow`, `plaster_green`, `plaster_pink`, `plaster_blue`, `plaster_white` (3 m, world-space ground grime shader), `stone_trim` (sills/cornices, also grime), `roof_tiles` (terracotta, 2 m) |
| openings | `window` (glass with reflections, painted frame), `window_lit` (same + warm interior emissive driven by light level), `shutter_green/brown/blue/cream`, `door_wood/green/blue` |
| wood | `wood`, `wood_dark` (planks, 1 m) |
| metal | `metal` (brushed galvanised poles), `metal_dark` (painted dark: lantern frames, railings), `bollard` (brown painted, chips + rust), `metal_green`, `chrome`, `brass` |
| props | `planter` (dark pot like the photo), `terracotta` |
| vegetation | `bark` (olive bark), `olive_leaves` (alpha-cut card) |
| cloth | `awning_red/green/blue/ochre` (striped canvas, stripes along U, DoubleSide), `cloth` (white, tint with variant), `cloth_white/beige/denim/red/green/black/grey`, `courier_jacket` |
| scooter / vehicles | `scooter_paint` (glossy cream, clearcoat), `scooter_stripe` (gloss black), `car_paint` (use `variant`), `chrome`, `rubber`, `tire` (tread along U), `leather` (dark navy seat), `leather_brown`, `plastic_black`, `glass` (transparent), `headlight`, `taillight` |
| lights / FX | `lantern_glass` (emissive, light-level driven, subtle flicker), `lantern_off`, `sunshard` (gold emissive), `flare`, `beam` (additive basic material for light cones) |
| creatures | `shadow`, `shadow_boss` (animated: iridescent fresnel edges, crawling veins, wobble, dissolve, hit flash), `shadow_eye` |
| characters | `skin`, `skin_light/medium/tan/dark`, `hair_dark/brown/blond/grey` |

`M.palettes` → `{ facade, shutter, door, awning, cloth, skin, hair }` arrays of names for random picks.
Unknown names log one warning and return a neutral fallback material (never undefined).

## Shadow creature material
Use `M.create('shadow')` (or `'shadow_boss'`) per enemy for per-instance uniforms (the shader program is shared):
`mat.userData.uniforms` = `{ uDissolve (0 = intact .. 1 = gone, burning orange edge), uHit (0..1 white flash),
uWobble (vertex wobble amount, default 1), uIntensity, uEdgeColor (THREE.Color), uTime (shared, driven by M.update) }`.
Call `mat.dispose()` when the enemy is removed (it unregisters itself). Works with skinned/instanced meshes.

## Service API
- `get(name)`, `variant(name, overrides)`, `create(name, overrides)`, `has(name)`, `list()`, `meters(name)`, `palettes`, `defs`
- `texture(name, channel = 'map')` – `name` = material or generator name; channels `map|normalMap|ormMap|alphaMap|emissiveMap`
- `textureSet(genName)` → `{ map, normalMap, ormMap, alphaMap?, emissiveMap?, size, hasAO, hasMetal }`
- `update(dt, raw)` – called by the system: time uniform, light-level tween, lantern flicker, envMap fallback
- `lightLevel` (0 day .. 1 night), `setLightLevel(v, duration = 3)` – lanterns, lit windows, head/tail lights
- `setGrime({ height = 1.4, strength = 1, ground = 0 })` – facade grime (world Y of street level, metres)
- `uniforms.uTime` – shared animated time uniform (seconds of game time) for your own shader patches
- `preload(names?, budgetMs = 12)` → Promise; `rebuild(quality)` – regenerate all textures at a new resolution
- `setAnisotropy(a?)`, `textureSize(gen)`, `quality`, `stats()` → `{ quality, materials, textures: {name: {size, ms}}, lightLevel }`
- Reflective materials (`chrome`, metals, paints, glass, windows) get a small procedural warm town envMap
  **only while `scene.environment` is null**; as soon as the environment system sets `scene.environment` they use it.

## Events
Listens:
- `time:phase {phase}` – tweens light level: day 0.06, golden 0.65, night 1, dawn 0.3 (4 s)
- `materials:lightLevel {level, duration}` – same as `setLightLevel`
- `renderer:quality {quality, mode}` – updates anisotropy; regenerates textures at the new size only if the user picked
  the quality explicitly (not on auto step-downs, to avoid hitches)

Emits:
- `materials:rebuilt {quality}` – after `rebuild()`

## Testing / showcase
No test meshes are added to the game scene. To inspect materials, run the smoke test with an `--eval` that builds a
temporary scene, e.g. set `game.get('renderer').passes.renderPass.scene` to a new scene filled with
`M.get(name)` spheres/boxes.
