# world (order 20, service `world`)

Files: `src/systems/world.js` (system + service), `src/world/` helpers:
`layout.js` (town plan, 1 m surface raster, river/bridge maths), `buildings.js` (frontage placement, backfill, facades, roofs),
`landmarks.js` (church + clock tower, sun fountain, walls/gates/water gates, bridges, market, park),
`props.js` (street furniture), `templates.js` (prop geometry templates + `stamp`), `ground.js` (paving, asphalt, curbs,
markings, river channel/quays, park paths, countryside, hills), `builder.js` (merged geometry batches),
`colliders.js` (2D collision grid), `nav.js` (nav grid + A*), `mats.js` (material resolution / world-owned materials),
`textures.js` (sign atlas, grass, hedge, water textures), `minimap.js`, `rng.js`.

## The town (seed 1337 by default, deterministic)
Walls are a square at ±190 m (playable bounds ±252 m incl. countryside). x = east, z = south, ground y = 0.
- **Corso Aurelio** (main street, z ≈ 0, 26 m wide: 12 m asphalt with parking bays, 7 m pavements): olive trees in dark round
  planters, lamps, bollards, sign poles ("Anfang / Halten für 30 Min."), parked cars + vans, rows of parked scooters, benches,
  café **Caffè Aurora** with umbrellas and festoon lights (opposite the spawn), kiosk at the Via del Duomo corner.
  West gate (Westtor) at x = −190, east gate (Osttor) at x = 190.
- **Piazza del Sole** (x −24..44, z −88..−36): **Sonnenbrunnen** (fountain with a golden sun, animated jets) at (10, −60),
  **Kirche San Lorenzo** (rose window, coat of arms) + **Glockenturm** (≈49 m, onion dome, working clock hands) on the north side,
  Café Morgenrot on the east side.
- **Marktplatz** (x −124..−80, z −80..−40): striped market stalls with produce, maypole on a stone basin.
- **River "Lumen"** around z ≈ 76 (centre line `layout.riverZ(x)`, 16 m wide, water at y −1.8, bed −2.8) with quays, parapets,
  promenades on both banks, arched bridges: Ponte Vecchio (x 30), Mühlbrücke (x −124), Ostbrücke (x 124), footbridge Liebessteg (x −40).
- **Stadtpark** (x −96..−10, z 104..170): hedges, gravel paths, trees, flower beds, benches, lamps, Musikpavillon (bandstand).
- 21 winding alleys (6.5 m, drivable) with wall lanterns, laundry lines, flower pots, crates, scooters. ~1100 buildings
  (3–5 storeys, pastel plaster, shutters, balconies, cornices, gable/hip roofs, chimneys, shop fronts with awnings + signs).
- Countryside outside the walls: grass, cypresses, ring of hills.

## Spawn
`spawnPoints.player` = (−21, 0, 9.6) on the south pavement of the Corso, facing west (`playerForward` (−1,0,0),
`playerYaw` = −π/2 = rotation.y for a model facing +Z; also set as `spawnPoints.player.yaw`). The hero scooter spot is
`spawnPoints.scooter` = `{position: (−24.6, 0, 9.3), forward: (−1,0,0), yaw}` (kept clear; vehicle system spawns there).
This frames the reference photo: pavement, olive planters, scooters, parked cars, bollards, café across the street.

## Service API (`game.get('world')`)
Geometry / queries
- `groundHeight(x, z)` → y. 0 almost everywhere; bridges hump up to 0.7 m (0.9 footbridge); river bed −2.8.
- `isWater(x, z)`, `waterLevel` (−1.8)
- `surfaceAt(x, z)` → `'road'|'sidewalk'|'alley'|'plaza'|'promenade'|'park'|'path'|'bridge'|'water'|'block'|'landmark'|'country'|'none'`
  (`block` = inside a building block). Useful for footstep sounds / tyre surfaces.
- `streetAt(x, z)` → `{id, name, kind}` or null; `locationName(x, z)` → German place name for HUD ("Corso Aurelio", "Piazza del Sole", …)
- `isOnRoad(x, z, {alleys=false})` → carriageway or street bridge (with `alleys: true` also alleys and promenades)
- `roadDirectionAt(x, z)` → unit Vector3 along the street at that point (or null)
- `randomRoadPoint({kind='road'|'alley'|'any', rng?, free?})` → Vector3 on a carriageway (inside the walls).
  `rng` = function returning 0..1; `free: true` = only walkable (not blocked by a parked car).
- `streets` → `[{id, name, kind:'main'|'street'|'alley'|'promenade', width, road, points: Vector3[]}]` (centre polylines; traffic/NPC routes)

Collision (2D xz with heights; boxes are oriented)
- `resolveCollision(pos, radius = 0.4, out?, opts?)` → pushes `pos` (mutated Vector3) out of colliders and clamps to `bounds`,
  returns `pos`. `out` (optional object) receives `{hit, depth, normal:{x,z}, collider}`. Instead of `out` you may pass a
  number = body height. Colliders whose top is below `pos.y` (e.g. planters 0.98 m, bollards 0.95 m, fountain rim 0.96 m)
  are ignored when standing/jumping above them. `opts`: `{height = 1.6, ignore(col) => bool}`.
- `raycastBlocking(from, to, opts?)` → nearest `{t, distance, point:{x,y,z}, normal:{x,z}, collider}` or null.
  A collider blocks if the ray's height at the hit is within its `[y0, y0 + h]` (buildings ≈ eave+roof height, so rays over roofs pass).
  Use for line of sight and camera collision. `opts.ignore(col)`.
- `colliders` (the `Colliders` instance), `addCollider({type:'box'|'circle'|'segment', x, z, hx, hz, ux, uz, r, ax, az, bx, bz, h, y0, tag, data})`
  → collider; `removeCollider(col)`. Collider tags: `building church tower wall gate parapet planter tree lamp bollard car scooter
  bench bin table sign kiosk stall hedge fountain bandstand pot crate prop`.

Navigation
- `navGrid` – 2 m cells over ±252 m: `cellSize, cols, rows, minX, minZ, walkable (Uint8Array, 1 = walkable)`,
  `isWalkable(x,z)`, `worldToCell(x,z)`, `cellToWorld(i,j)`, `nearestWalkable(x,z,maxR)`, `lineOfSight(ax,az,bx,bz)`,
  `findPath(a, b, {maxNodes=30000, smooth=true})` → `Vector3[]` (string-pulled, y = ground height) or null.
  Typical cost 1–6 ms across town. Shortcut: `world.findPath(a, b, opts)`, `world.isWalkable(x, z)`.

Places
- `spawnPoints` → `{player, playerForward, playerYaw, scooter:{position, forward, yaw},
  deliveryPoints: [{id, name, kind, street, position, facing}], enemyLairs: [{id, name, position}]}`
  - 38 delivery points: every named shop door (`id: 'shop_<n>'`, e.g. "Bäckerei Sonnenschein", kind "Bäckerei") plus
    `kirche`, `pavillon`, `markt`, `brunnen`, `westtor`, `steg`. Positions are walkable, in front of the door.
  - 27 enemy lairs: middle of every alley ("Dunkle Ecke · Nordgasse"), next to each bridge ("Unter der Ponte Vecchio"),
    park corner, behind the church.
- `pois` → `[{id, name, type, position (Vector3), radius, height?}]` – piazza, corso, cafés, river, church, bell tower, fountain,
  gates, bridges, market, park, bandstand (for minimap icons / fast travel / photo spots).
- `bounds` → `{minX, maxX, minZ, maxZ, size, center, town:{minX..maxZ}}` (town = the walls)
- `minimap` → `{canvas (512² top-down image), size, bounds, worldToMap(x,z) → [u,v] 0..1, mapToWorld(u,v)}`
- `parkedCars` `[{position, forward, van}]`, `trees` `[[x,z], …]`, `shopNames`, `lanterns` (environment lantern handles)

Misc
- `root` (THREE.Group 'world'), `layout` (raw plan + raster), `seed`, `buildMs`, `stats()` → `{meshes, triangles, chunks, buildings, shops, lanterns, colliders}`
- `setDetailDistance(m)` – override the LOD distance (null = quality default)
- `setDebugView(pos, target)` / `setDebugView(null)` – force the camera to a view every frame (screenshots, photo tests)

## Rendering / performance
- All geometry is merged per (chunk, layer, material). Layers: `ground`, `base` (always; 128 m chunks), `detail`
  (window frames, shutters, signs, awnings, lamps, trees; 80 m chunks, hidden beyond 75/125/190 m for low/medium/high),
  `micro` (scooters, bollards, café furniture, balusters, flowers; 64 m chunks, hidden beyond 45/70/110 m), `far` (hills).
- Colour variants share one material via vertex colours (`plaster|vc`, `shutter|vc`, `roof_tiles|vc`, `stone_trim|vc`,
  `car_paint|vc`, `scooter_paint|vc`, `cloth|vc`, `paint|vc`), so a street costs ~30–40 draw calls per chunk.
- ~1 M triangles total, ~350–450 draw calls in typical street views, generation ≈ 0.9 s (blocks `init`).
- Uses the `materials` service (preloads the needed set) and falls back to plain `MeshStandardMaterial`s without it.
  World-owned materials: grass, hedge/foliage, water (scrolling normals), fountain jets, sign atlas (glows at night),
  rose window, olive/park leaves (`materials.create('olive_leaves')` + wind-sway vertex patch driven by `environment.wind`).

## Lanterns
~315 lanterns are registered via `environment.addLantern` (street lamps, wall lanterns in alleys, bridge lamps, gate lamps,
bandstand + Corso festoon bulbs with `castLight:false`). Lamp glass uses `lantern_glass` (light-level driven by materials).

## Events
Emits: `world:ready {world}` (after the service is provided).
Listens: `renderer:quality` (LOD distances), `renderer:beforeRender` (only while a debug view is set).

## game.state
`state.world = {seed}` – set `game.state.world.seed` before the world inits to generate a different town.
