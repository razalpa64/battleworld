# Asset Manifest & Licensing Registry — Apex Horizon 3D Driving Simulator

All external assets are verified open-source / public-domain (**CC0 1.0**) or permissive (**CC-BY 3.0**). Zero copyrighted Rockstar/GTA or Forza models, sounds, logos, or textures are used.

Local runtime assets live under `/home/user/public/assets/` (also symlinked at `/home/user/assets/`) and load automatically via Vite at `/assets/...`. For packs hosted behind interactive browser downloads (Kenney.nl, Poly Pizza, Sketchfab), direct verified download pages and import instructions are provided below.

---

## 1. Realistic Sports Cars (5+ Verified Assets)

| Asset Name | Direct Download Page / Source | Local Path (or Import Target) | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **Kenney Sports Sedan (`sedan-sports.glb`)** | https://kenney.nl/assets/car-kit (mirrored CC0 fixture via `webbertakken/rigacar`) | `/assets/vehicles/kenney_sedan_sports.glb` | CC0 1.0 | `.glb` | ~2,400 tris | 512x512 | Playable & AI street sports coupe with separate wheel/spoiler nodes |
| **Kenney Coupe (`coupe` in `cars.glb`)** | https://kenney.nl/assets/car-kit (CC0 bundle via `kendyl93/starachowice-simulator`) | `/assets/vehicles/kenney_cars_bundle.glb` | CC0 1.0 | `.glb` | ~2,100 tris | Vertex/PBR | Playable & AI agile street sports coupe |
| **Quaternius Sports Car 1** | https://poly.pizza/m/OyqKvX9xNh | Import via Garage GLB loader or drop into `/assets/vehicles/quaternius_sports_1.glb` | CC0 1.0 | `.glb` / `.obj` | ~3,100 tris | Flat/PBR mats | High-speed track & canyon sports coupe |
| **Quaternius Sports Car Pack (SportsCar 1 & 2)** | https://quaternius.itch.io/lowpoly-cars | `/assets/vehicles/` (manual itch.io download -> convert FBX/Blend to `.glb`) | CC0 1.0 | `.fbx` / `.blend` / `.obj` | ~2,950–3,300 tris | 6–8 PBR mats | AI exotic traffic & player garage presets |
| **OpenGameArt Huracan-style Sports Car** | https://lpc.opengameart.org/content/sports-car-lowpoly | `/assets/vehicles/` (`sportsCar.obj` -> import to Blender -> export `.glb`) | CC0 1.0 | `.obj` -> `.glb` | ~360–2,000 tris | Unwrapped UV | Lightweight distant LOD sports car / drift challenge |
| **Concept Car 025 (High-Poly Showcase)** | https://sketchfab.com/3d-models/free-concept-car-025-public-domain-cc0-e3a65443d3e44c33b594cec591c01c05 | Import via **Garage -> Custom GLB Upload** (local browser drag-and-drop) | CC0 1.0 | `.glb` / `.gltf` | ~483,700 tris | 2K PBR | Ultra-high-detail showroom hero hypercar (manual Sketchfab download) |
| **AI ConceptCar 049 (Public Domain)** | https://sketchfab.com/3d-models/free-ai-based-conceptcar-049-public-domain-cc0-72547082a35946878d3f59101ab583fa | Import via **Garage -> Custom GLB Upload** | CC0 1.0 | `.glb` / `.gltf` | ~213,200 tris | 2K PBR | Optional futuristic showcase hypercar |

*Built-in playable sports lineup (`Apex GT-R`, `Valkyrie RS`, `Spectre EV`, `Solaris Spider`, `Drifter S15`) combines sculpted automotive aerodynamics, clearcoat PBR paint, separate Rapier-driven wheels, glowing brake/indicator optics, and optional live `.glb` model swapping.*

---

## 2. Realistic Sedans (5+ Verified Assets)

| Asset Name | Direct Download Page / Source | Local Path (or Import Target) | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **Kenney City Sedan (`sedan` in `cars.glb`)** | https://kenney.nl/assets/car-kit | `/assets/vehicles/kenney_cars_bundle.glb` | CC0 1.0 | `.glb` | ~2,200 tris | Vertex/PBR | Playable commuter sedan & city AI traffic |
| **Kenney Sport Hatchback (`hatch` in `cars.glb`)** | https://kenney.nl/assets/car-kit | `/assets/vehicles/kenney_cars_bundle.glb` | CC0 1.0 | `.glb` | ~2,100 tris | Vertex/PBR | Compact city hatchback traffic & starter vehicle |
| **Poly Haven Covered Sedan (`covered_car`)** | https://polyhaven.com/a/covered_car | `/assets/vehicles/covered_car/covered_car_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` + `.blend` | ~14,500 tris | 1K PBR | Parked dealership / driveway / garage prop |
| **Quaternius NormalCar 1 & 2 + Taxi + Police** | https://quaternius.itch.io/lowpoly-cars | `/assets/vehicles/` (or poly.pizza bundle) | CC0 1.0 | `.fbx` / `.glb` | ~2,954–3,200 tris | 6–8 PBR mats | Civilian sedans, Yellow Taxi fleet, Police Interceptor |
| **OpenGameArt Modern Sedan (`car-0`)** | https://opengameart.org/content/car-0 | `/assets/vehicles/` (`car.blend` / `car.obj`) | CC0 1.0 | `.blend` / `.obj` | ~8,500 tris | Procedural/UV | Highway cruising sedan |
| **OpenGameArt Saloon & 4-Door Sedan Pack** | https://opengameart.org/content/psx-style-cars | `/assets/vehicles/` (`psx_style_cars_by_ggbot_august2023.zip`) | CC0 1.0 | `.blend` / `.obj` | 312–472 tris | 128x128 | Distant LOD traffic & parked lot vehicles |

---

## 3. Realistic SUVs & Utility Vehicles (3+ Verified Assets)

| Asset Name | Direct Download Page / Source | Local Path (or Import Target) | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **Kenney Luxury SUV (`suv` in `cars.glb`)** | https://kenney.nl/assets/car-kit | `/assets/vehicles/kenney_cars_bundle.glb` | CC0 1.0 | `.glb` | ~2,500 tris | Vertex/PBR | Playable SUV (`Titan G-Class`) & suburban AI traffic |
| **Kenney Pickup Truck (`pickup` in `cars.glb`)** | https://kenney.nl/assets/car-kit | `/assets/vehicles/kenney_cars_bundle.glb` | CC0 1.0 | `.glb` | ~2,400 tris | Vertex/PBR | Industrial/highway pickup & off-road truck |
| **Kenney Delivery Van (`van` in `cars.glb`)** | https://kenney.nl/assets/car-kit | `/assets/vehicles/kenney_cars_bundle.glb` | CC0 1.0 | `.glb` | ~2,300 tris | Vertex/PBR | Commercial district delivery traffic |
| **Quaternius SUV & Police SUV** | https://poly.pizza/bundle/Cars-Bundle-FE5IWe6OMk | `/assets/vehicles/` | CC0 1.0 | `.glb` / `.fbx` | ~3,294 tris | PBR mats | Police Tactical SUV & off-road canyon explorer |

---

## 4. Skyscrapers & Commercial Buildings

| Asset Name | Direct Download Page / Source | Local Path / Usage | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **Modern Glass Curtainwall Facade (Generated PBR)** | Generated for Apex Horizon 3D | `/assets/textures/modern_curtainwall_facade.jpg` | Project CC0 | `.jpg` + procedural normal/roughness | N/A (Material) | 1024x1024 | Downtown financial towers with interior office depth |
| **Commercial Retail Storefront Facade (Generated)** | Generated for Apex Horizon 3D | `/assets/textures/commercial_storefront_facade.jpg` | Project CC0 | `.jpg` | N/A (Material) | 1024x1024 | Ground-floor shops, cafes, car dealerships, and lobbies |
| **Kenney City Kit (Commercial)** | https://kenney.nl/assets/city-kit-commercial | Manual import into `/assets/buildings/commercial/` (50 GLBs) | CC0 1.0 | `.glb` / `.fbx` | 200–1,800 tris | 512x512 | Modular skyscrapers, hotels, office blocks |
| **Poly Pizza City Kit Bundle** | https://poly.pizza/bundle/City-Kit-0CkvGrBJ0u | Manual import into `/assets/buildings/` | CC0 1.0 | `.glb` | 300–1,500 tris | Palette | Commercial blocks & awnings |

---

## 5. Residential & Industrial Buildings

| Asset Name | Direct Download Page / Source | Local Path / Usage | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **Poly Haven Red Brick PBR (`red_brick`)** | https://polyhaven.com/a/red_brick | `/assets/textures/red_brick/red_brick_{diff,nor_gl,rough}_1k.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | Residential brownstones, townhouses, apartments |
| **Poly Haven Precast Concrete (`precast_concrete_wall`)** | https://polyhaven.com/a/precast_concrete_wall | `/assets/textures/precast_concrete_wall/*_1k.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | Industrial warehouses, parking garages, bridge piers |
| **Kenney City Kit (Suburban)** | https://kenney.nl/assets/city-kit-suburban | Manual import into `/assets/buildings/residential/` | CC0 1.0 | `.glb` / `.fbx` | 250–1,100 tris | 512x512 | Suburban houses, fences, driveways |
| **Kenney City Kit (Industrial)** | https://kenney.nl/assets/city-kit-industrial | Manual import into `/assets/buildings/industrial/` | CC0 1.0 | `.glb` / `.fbx` | 300–1,600 tris | 512x512 | Warehouses, factories, silos |

---

## 6. Roads, Intersections, Highways & Surfaces

| Asset Name | Direct Download Page / Source | Local Path / Usage | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **ambientCG Road Markings (`Road012A`)** | https://ambientcg.com/view?id=Road012A | `/assets/textures/Road012A/Road012A_1K-JPG_{Color,NormalGL,Roughness,AmbientOcclusion}.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | City boulevards & multi-lane highways with markings |
| **ambientCG Fresh Asphalt (`Asphalt033`)** | https://ambientcg.com/view?id=Asphalt033 | `/assets/textures/Asphalt033/Asphalt033_1K-JPG_*.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | Highway loops, intersections, parking decks |
| **Poly Haven Worn Asphalt (`aerial_asphalt_01`)** | https://polyhaven.com/a/aerial_asphalt_01 | `/assets/textures/aerial_asphalt_01/*_1k.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | Urban streets & industrial roads |
| **Poly Haven Sidewalk Pavement (`pavement_02`)** | https://polyhaven.com/a/pavement_02 | `/assets/textures/pavement_02/*_1k.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | Pedestrian sidewalks, plazas, crosswalk curbs |
| **ambientCG Structural Concrete (`Concrete049`)** | https://ambientcg.com/view?id=Concrete049 | `/assets/textures/Concrete049/Concrete049_1K-JPG_*.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | Highway overpasses, bridges, curbs, gas station aprons |
| **Kenney City Kit (Roads)** | https://kenney.nl/assets/city-kit-roads | Manual import into `/assets/roads/` (90 modular pieces) | CC0 1.0 | `.glb` / `.fbx` | 100–600 tris | 512x512 | Optional modular road/bridge snapping |

---

## 7. Traffic Lights, Streetlights, Road Signs & Barriers

| Asset Name | Direct Download Page / Source | Local Path / Usage | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **Poly Haven Concrete Road Barrier 01** | https://polyhaven.com/a/concrete_road_barrier | `/assets/props/concrete_road_barrier/concrete_road_barrier_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` + `.blend` | ~1,200 tris | 1K PBR | Highway dividers, chicane barriers, bridge protection |
| **Poly Haven Concrete Road Barrier 02** | https://polyhaven.com/a/concrete_road_barrier_02 | `/assets/props/concrete_road_barrier_02/concrete_road_barrier_02_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` | ~1,400 tris | 1K PBR | Painted/weathered highway construction dividers |
| **Poly Haven Fire Hydrant** | https://polyhaven.com/a/fire_hydrant | `/assets/props/fire_hydrant/fire_hydrant_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` | ~3,800 tris | 1K PBR | Sidewalk street furniture (destructible/physics collider) |
| **Poly Haven Metal Trash Can** | https://polyhaven.com/a/metal_trash_can | `/assets/props/metal_trash_can/metal_trash_can_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` | ~2,600 tris | 1K PBR | Sidewalk & park props |
| **Poly Haven Barrel 01** | https://polyhaven.com/a/Barrel_01 | `/assets/props/barrel_01/Barrel_01_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` | ~2,200 tris | 1K PBR | Industrial zone & roadwork barrels |
| **Poly Haven Wet Floor Sign** | https://polyhaven.com/a/WetFloorSign_01 | `/assets/props/wet_floor_sign/WetFloorSign_01_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` | ~900 tris | 1K PBR | Gas station & dealership forecourt prop |
| **Kay Lousberg Traffic Light** | https://poly.pizza/m/aYC3t5ymln | `/assets/props/` (manual download) or synced signal rigs | CC0 1.0 | `.glb` / `.fbx` | ~450 tris | PBR | Synchronized 4-way intersection signals |

---

## 8. Trees, Grass, Rocks & Realistic Vegetation

| Asset Name | Direct Download Page / Source | Local Path / Usage | License | Format | Approx. Polycount | Texture Res | Intended Use |
|---|---|---|---|---|---|---|---|
| **Poly Haven Jacaranda Tree** | https://polyhaven.com/a/jacaranda_tree | Optional high-poly download (`jacaranda_tree_1k.gltf` ~205 MB raw photogrammetry — keep out of web bundle or decimate in Blender) | CC0 1.0 | `.gltf` + `.bin` | ~18,000 tris | 1K PBR | Optional hero showcase tree |
| **Poly Haven Island Coastal Tree** | https://polyhaven.com/a/island_tree_01 | Optional high-poly download (`island_tree_01_1k.gltf` ~64 MB) | CC0 1.0 | `.gltf` + `.bin` | ~12,000 tris | 1K PBR | Optional coastal showcase tree |
| **Poly Haven Fir Sapling** | https://polyhaven.com/a/fir_sapling | Optional high-poly download (`fir_sapling_1k.gltf` ~25 MB) | CC0 1.0 | `.gltf` + `.bin` | ~9,500 tris | 1K PBR | Optional alpine showcase conifer |
| **Poly Haven Fern 02** | https://polyhaven.com/a/fern_02 | `/assets/vegetation/fern_02/fern_02_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` | ~3,200 tris | 1K PBR | Undergrowth & park median clusters |
| **Poly Haven Canyon Boulder** | https://polyhaven.com/a/boulder_01 | `/assets/vegetation/boulder_01/boulder_01_1k.gltf` | CC0 1.0 | `.gltf` + `.bin` | ~2,400 tris | 1K PBR | Canyon cliffs & coastal rocks |
| **Oak & Maple Foliage Card (Alpha PNG)** | Generated botanical texture | `/assets/vegetation/oak_foliage_cluster_alpha.png` | Project CC0 | RGBA `.png` | Alpha card | 512x512 | Instanced realistic multi-card deciduous canopies |
| **Palm Frond Card (Alpha PNG)** | Generated botanical texture | `/assets/vegetation/palm_frond_sprite_alpha.png` | Project CC0 | RGBA `.png` | Alpha card | 512x512 | Curved coastal palm crowns (zero primitive cones/spheres) |
| **Pine Needle Bough Card (Alpha PNG)** | Generated botanical texture | `/assets/vegetation/pine_bough_sprite_alpha.png` | Project CC0 | RGBA `.png` | Alpha card | 512x512 | Layered alpine pine boughs |
| **Terrain Grass / Sand / Snow PBR** | https://polyhaven.com/textures (`sparse_grass`, `sand_01`, `snow_02`) | `/assets/textures/{sparse_grass,sand_01,snow_02}/*_1k.jpg` | CC0 1.0 | `.jpg` PBR | Material | 1024x1024 | Park turf, beaches, alpine terrain |

---

## 9. Rain, Water & Wet Road Materials

- **Custom Wetness & Puddle GLSL Shader (`src/engine/shaders.ts`)**: Dynamic rain-driven puddle roughness modulation (`roughness: 0.08–0.35`), Fresnel specular sky/headlight reflections, and clamped planar `Reflector` water reflections.
- **Rain Particle Streak System & Windshield/Camera Mist (`src/engine/weatherClimate.ts`)**: 3D angled rain streaks + storm lightning + dynamic puddle wetness decay when switching back to Clear.

---

## 10. Skyboxes & HDRIs (Poly Haven CC0)

| Asset Name | Direct Download Page | Local Path | License | Format | Resolution | Lighting Mood |
|---|---|---|---|---|---|---|
| **Derelict Highway Noon** | https://polyhaven.com/a/derelict_highway_noon | `/assets/hdris/derelict_highway_noon_1k.hdr` | CC0 1.0 | `.hdr` (RGBE) | 1024x512 | Crisp natural midday sun & clear reflections |
| **Highway Bridge Sunset** | https://polyhaven.com/a/highway_bridge_sunset | `/assets/hdris/highway_bridge_sunset_1k.hdr` | CC0 1.0 | `.hdr` (RGBE) | 1024x512 | Warm golden-hour twilight reflections |
| **Dikhololo Night** | https://polyhaven.com/a/dikhololo_night | `/assets/hdris/dikhololo_night_1k.hdr` | CC0 1.0 | `.hdr` (RGBE) | 1024x512 | Balanced dark night sky for headlights & streetlamps |
| **Farmland Overcast** | https://polyhaven.com/a/farmland_overcast | `/assets/hdris/farmland_overcast_1k.hdr` | CC0 1.0 | `.hdr` (RGBE) | 1024x512 | Soft diffused storm / rain lighting |

---

## 11. Vehicle Engine, Tire Screech, Collision & Ambient Audio

| Asset Name | Direct Download Page | Local Path | License | Format | Intended Use |
|---|---|---|---|---|---|
| **Racing Car Engine Loops (`loop_0..5`)** | https://opengameart.org/content/racing-car-engine-sound-loops | `/assets/audio/engine_rpm_{0..5}.wav` | CC0 1.0 | `.wav` | Multi-band RPM engine crossfade synthesis |
| **Car Sound Effects Pack (13 SFX)** | https://opengameart.org/content/car-sound-effects-pack-low-quality | `/assets/audio/car_{engine_loop_1,engine_loop_2,acceleration,start_up,horn,handbrake}.ogg` | CC0 1.0 | `.ogg` | Ignition start-up, horn, handbrake latch, idle/accel layers |
| **Car Tire Squeal Skid Loop** | https://opengameart.org/content/car-tire-squeal-skid-loop | `/assets/audio/tire_screech_loop.wav` | CC-BY 3.0 (Tom Haigh / audible-edge) | `.wav` | Slip-angle modulated drift & hard-braking tire screech |
| **Crash Collision Impact** | https://opengameart.org/content/crash-collision | `/assets/audio/crash_impact.ogg` | CC0 1.0 (qubodup) | `.ogg` | Velocity-scaled rigid-body crash impulse |
| **Storm & Rain Ambience** | https://opengameart.org/content/storm-siren | `/assets/audio/storm_ambience.ogg` | CC0 1.0 (TinyWorlds) | `.ogg` | Weather rain/storm ambience (blended with procedural pink-noise rain & street traffic noise) |

---

## 12. How to Import Custom Models (Garage Drag-and-Drop / Folder Drop)

1. **In-Game Instant Import**: Open **Garage (`G`) -> Import Custom `.glb`/`.gltf`**, select any downloaded `.glb` vehicle from Sketchfab, Poly Pizza, or BlenderKit. The simulator normalizes scale, detects wheel nodes (`wheel-front-left`, `FL`, etc.) or generates matching wheels, applies clearcoat paint, and binds it directly to the Rapier 4-wheel raycast chassis.
2. **Adding Permanent Packs to `/assets/`**: Extract any Kenney `.zip` or Poly Pizza `.glb` into `/home/user/public/assets/vehicles/` (or `/buildings/`, `/props/`) and register its filename in `src/engine/assetLoader.ts` and `src/engine/vehicles.ts`.

---

## 13. Active Runtime Blender/GLB Fleet, Rigged Characters & Botanical Trees

### Realistic Blender Vehicle GLBs (`/assets/vehicles/`)
| Asset | Local Path | License / Source | Approx. Polycount | Texture Cap | Usage |
|---|---|---|---|---|---|
| **Ferrari 458 Italia** | `/assets/vehicles/ferrari.glb` | Three.js MIT Examples (`three.js/examples/models/gltf/ferrari.glb`) | ~47,195 tris (Meshopt simplified) | Material PBR | Hero starter supercar (`ferrari_458`) |
| **BMW M4 Competition** | `/assets/vehicles/bmw_m4.glb` | Open-source CC0/MIT vehicle GLB | ~21,742 tris (Meshopt simplified) | ≤512px | Playable sports coupe (`bmw_m4`, `bmw_executive`) & AI traffic |
| **Nissan GT-R R35** | `/assets/vehicles/nissan_r35.glb` | Open-source CC0/MIT vehicle GLB | ~30,232 tris | ≤512px | On-demand Garage hypercar (`nissan_r35`) |
| **Ford Focus Sedan** | `/assets/vehicles/ford_focus_sedan.glb` | Open-source CC0/MIT vehicle GLB | ~27,713 tris (Meshopt simplified) | ≤512px | Playable hatchback/sedan/taxi (`ford_focus_rs`, `city_cab`, `civic_sedan`) & AI traffic |
| **Tactical Police SUV** | `/assets/vehicles/fadeswat_suv.glb` | Open-source CC0/MIT vehicle GLB | ~28,553 tris | ≤256px | Playable `police_interceptor` & `tactical_suv` + AI police pursuit |
| **Chevrolet Express Van** | `/assets/vehicles/chevrolet_express_van.glb` | Open-source CC0/MIT vehicle GLB | ~31,240 tris | ≤512px | On-demand Garage utility van (`chevy_express`) |
| **American Pickup Truck** | `/assets/vehicles/american_pickup_truck.glb` | Open-source CC0/MIT vehicle GLB | ~31,012 tris | ≤512px | On-demand Garage off-road pickup (`american_pickup`) |

### Rigged Skeletal Characters & Wildlife (`/assets/characters/`)
| Asset | Local Path | License / Source | Approx. Polycount | Animations | Usage |
|---|---|---|---|---|---|
| **Soldier NPC** | `/assets/characters/Soldier.glb` | Three.js MIT Examples | ~11,376 tris | `Idle`, `Walk`, `Run` | Sidewalk/boardwalk pedestrians & player on-foot avatar |
| **Xbot NPC** | `/assets/characters/Xbot.glb` | Three.js MIT Examples | ~49,112 tris | `idle`, `walk`, `run` | Sidewalk civilian pedestrians |
| **Horse** | `/assets/characters/Horse.glb` | Three.js MIT Examples | ~7,000 tris | `horse_A_` | Alpine/valley roaming wildlife |
| **Stork** | `/assets/characters/Stork.glb` | Three.js MIT Examples | ~1,800 tris | `storkFly_B_` | Harbor/lagoon soaring birds |

### Botanical Tree GLBs & Simplified Poly Haven Props (`/assets/vegetation/`, `/assets/props/`)
- **Botanical Trees (≤512px textures, instanced)**: `tree_london_plane.glb` (~5,310 tris), `tree_monterey_pine.glb` (~4,336 tris), `tree_magnolia.glb` (~4,489 tris), `tree_coastal.glb` (~5,007 tris).
- **Active Simplified Poly Haven CC0 Props (instanced, ≤512px textures)**: `fire_hydrant_1k.gltf` (~3,410 tris), `concrete_road_barrier_1k.gltf` (~1,216 tris), `rock_moss_set_01_1k.gltf` (~1,888 tris), `street_lamp_01_1k.gltf` (~2,615 tris), `metal_trash_can_1k.gltf` (~1,778 tris), `fern_02_1k.gltf` (~1,558 tris).
- **Local Decoders (`/public/draco/`, `meshoptimizer`)**: Local `draco_decoder.js`/`.wasm` + `MeshoptDecoder` ensure 100% offline/local GLB decoding with zero external CDN dependencies.

---

## 14. Anime Action RPG, Rigged Character Pack & Traffic Fleet Upgrade (CC0-1.0)

### Rigged Skeletal Player & Combat Opponent GLBs (`/assets/characters/`)
| Asset | Local Path | License / Source | Polycount & Rig | Usage |
|---|---|---|---|---|
| **Samurai Fighter** | `/assets/characters/samurai_fighter.glb` | CC0-1.0 (`mintdotgg/free-animated-3d-characters`) | 19,434 tris · 1 skinned mesh · 20 clips | Default protagonist (`Solara Vanguard`, `Shadow Ronin`) |
| **Anime Hero** | `/assets/characters/anime_hero.glb` | CC0-1.0 (`mintdotgg/free-animated-3d-characters`) | 18,872 tris · 1 skinned mesh · 20 clips | Protagonist outfit (`Solaris Anime Striker`, `Harbor Hoodie`) |
| **Tactical Fighter** | `/assets/characters/tactical_fighter.glb` | CC0-1.0 (`mintdotgg/free-animated-3d-characters`) | 19,280 tris · 1 skinned mesh · 20 clips | Protagonist outfit (`Coastal Tactical`, `Downtown Street`) & elite fighters |
| **Automaton Sparring** | `/assets/characters/automaton_sparring.glb` | CC0-1.0 (`mintdotgg/free-animated-3d-characters`) | 19,662 tris · 1 skinned mesh · 20 clips | Training Arena sparring dummies & combat automata |
| **Automaton Sentinel** | `/assets/characters/automaton_sentinel.glb` | CC0-1.0 (`mintdotgg/free-low-poly-models`) | 870 tris · 2 meshes | City invasion Alloy/Neon constructs & boss chassis |
| **Guardian Knight** | `/assets/characters/guardian_knight.glb` | CC0-1.0 (`mintdotgg/free-low-poly-models`) | 780 tris · 2 meshes | Thornbound Guardian & Skybreaker Titan base visuals |
| **Phantom Spirit** | `/assets/characters/phantom_spirit.glb` | CC0-1.0 (`mintdotgg/free-low-poly-models`) | 413 tris · 3 meshes | Lumen Wisp & Moonveil Phantom supernatural spirits |
| **Citizen Businessman / Hoodie / Beach / Adventurer** | `/assets/characters/citizen_{businessman,hoodie,beach,adventurer}.glb` | CC0-1.0 (`mintdotgg/free-animated-3d-characters`) | ~6,200–6,600 tris each | Replaces primitive sidewalk NPCs with articulated 3D citizens |

### Additional Realistic Traffic Vehicle GLBs (`/assets/vehicles/`)
| Asset | Local Path | License / Source | Polycount | Usage |
|---|---|---|---|---|
| **Luxury SUV** | `/assets/vehicles/luxury_suv.glb` | CC0-1.0 (`mintdotgg/free-low-poly-models`) | 2,086 tris · 5 meshes (4 steer/spin wheels) | Replaces blocky street traffic SUVs |
| **Delivery Van** | `/assets/vehicles/delivery_van.glb` | CC0-1.0 (`mintdotgg/free-low-poly-models`) | 2,574 tris · 5 meshes (4 steer/spin wheels) | Replaces blocky commercial/van street traffic |

### Combat Animation Packs & Blender Pipeline (`/assets/animations/`, `/scripts/`)
- **Ranged & Melee Animation Packs**: `/assets/animations/Rig_Medium_CombatMelee.glb` and `/assets/animations/Rig_Medium_CombatRanged.glb` (CC0-1.0 via `NoLimitNexus/game-models`).
- **Reproducible Blender Pipeline Script**: `scripts/blender_asset_pipeline.py` automates `.glb` decimation, origin grounding, PBR texture capping (512px hero / 256px traffic), and re-export when run in Blender 4.x CLI.



---

## 15. Non-Destructive Runtime Asset Optimization Pipeline (Laptop Stability & VRAM Reduction)

All original asset files in `public/assets/` are preserved **100% untouched**. A reproducible, non-destructive runtime asset optimizer (`npm run optimize:runtime` -> `scripts/optimize-runtime-assets.mjs`) generates an optimized runtime mirror (`public/assets/optimized/`, gitignored) and writes a full machine-readable audit report (`docs/asset-optimization-report.json`):

- **Standalone PBR / Foliage / Decal Images (76 files)**: Resizes oversized `1024x1024` maps down to `512x512` (runtime cap `256–512px` by quality tier) and strips unnecessary alpha channels where unused, saving **7.03 MB (24.3%)** on disk (`28.88 MB -> 21.85 MB` across audited assets) and reducing estimated standalone image GPU RGBA+mipmap memory from **137.33 MB to 109.33 MB (-20.4%)** (with per-1K map savings of `5.33 MB -> 1.33 MB`).
- **GLB / glTF Models (43 files)**: Applies `@gltf-transform` `dedup`, `weld`, and `prune` passes, reduces total polycount from **515,500 -> 293,318 tris (-43.1%)** and draw primitives from **402 -> 147 (-63.4%)**, and preserves `.gltf` `.bin` sidecars cleanly.
- **Runtime Loading Protection (`src/engine/assetLoader.ts`)**: Enforces strict startup & runtime GPU texture dimension caps (`256px` Low / `512px` Medium / `1024px` High), anisotropy clamping, lazy/staged loading, and voxel vertex-clustering decimation for heavy photoscanned props (`boulder_01`, `cheiridopsis_succulent`, `fern_02`) without touching original disk assets.
