# APEX HORIZON 3D — Open-World Driving Simulator

A realistic, open-world 3D browser driving simulator powered by **Three.js (WebGL2)**, **Rapier 3D (`@dimforge/rapier3d-compat`)** raycast vehicle physics, real **CC0 PBR textures, HDRIs, 3D models & audio**, and an automotive telemetry UI.

---

## Features

- **Rapier 3D Raycast Vehicle Physics**:
  - Real rigid-body chassis with lowered center of mass, continuous collision detection (`CCD`), and 4-wheel raycast suspension.
  - Wheels visually travel up and down inside the wheel arches with suspension compression, steer into turns, and spin proportionally.
  - Engine torque curve, live RPM & redline, **Automatic & Manual (6-speed + Reverse)** transmissions, wet-road tire friction loss, handbrake drifting, fuel consumption, and crash impact damage.
- **13 Playable Vehicles + Custom `.glb` / `.gltf` Loader**:
  - **5 Sports Cars**: `Velora Apex GT`, `Alpine 911 Turbo RS`, `Kurogane Skyline R34`, `Dominator V8 Super`, `Apex Monza GT (CC0 GLB)`
  - **5 Sedans**: `Horizon Executive S5`, `Civic Touring LX (CC0 GLB)`, `Veloce RS Hatch (CC0 GLB)`, `Metro Police Interceptor`, `Horizon Yellow Cab`
  - **3 SUVs & Utility**: `Summit 4x4 Overland`, `Monarch Estate SUV (CC0 GLB)`, `Titan Utility 4x4 (CC0 GLB)`
  - **Garage Import**: Drag/select any local `.glb` / `.gltf` car file in the Garage to normalize and drive it on the Rapier physics chassis.
- **4 Camera Views**: Chase, **Cockpit** (with rotating interior steering wheel & dashboard), Hood, and Cinematic.
- **Modular Open-World Districts**:
  - Downtown Financial & Commercial core (curtainwall glass towers + ground-floor storefronts), Red-Brick Residential neighborhood, Industrial Harbor & Container Docks, Alpine Mountain Canyon, Coral Lagoon Causeway, and Sakura Heritage Valley.
  - **3 Functional Gas Stations** (drive onto the green service pad to refuel & repair), **Horizon Prestige Motors Dealership**, and **Parking Lots**.
  - **Realistic Multi-Tier Botanical Trees**: Alpha-cutout oak/maple, coastal palm, and alpine pine foliage cards on branching trunks mixed with Poly Haven 3D `fern_02` & `boulder_01` models.
- **Living City & Audio**:
  - Synchronized 4-way traffic signals, traffic vehicles that stop on red/yellow lights and brake behind cars ahead, sidewalk pedestrians, police pursuit units, and wildlife.
  - Multi-layer Web Audio + OpenGameArt engine loops, gear shifts, tire screech, wind rush, urban ambience, horn, ignition, rain, and crash impacts.
- **Graphics Presets & Controls**: Low / Medium / High presets, KM/H / MPH units, 6 weather modes, 4 seasons, pause lobby (`Esc`), and mobile touch controls.

---

## Installation & Running

```bash
npm install
npm run dev       # Starts Vite dev server at http://localhost:5173
npm run build     # Type-checks and builds production bundle
npm run preview   # Serves production build
```

---

## Controls

| Action | Key |
|---|---|
| Accelerate / Brake / Reverse | `W` / `S` or `↑` / `↓` |
| Steer | `A` / `D` or `←` / `→` |
| Handbrake / Drift | `Space` |
| Nitro Boost | `Shift` |
| Cycle Camera (Chase / Cockpit / Hood / Cinematic) | `C` |
| Toggle Automatic / Manual Transmission | `T` |
| Shift Down / Up (Manual) | `Q` / `E` |
| Left / Right Turn Indicators | `Z` / `X` |
| High Beam Headlights | `L` |
| Horn | `H` |
| Enter / Exit Vehicle | `F` |
| Hail Nearest Traffic | `G` |
| Recover Vehicle | `R` |
| Pause / Lobby Menu | `Esc` |

---

## Asset Credits & Architectural References

See [`ASSET_MANIFEST.md`](./ASSET_MANIFEST.md) for the complete asset registry, direct download pages, polycounts, texture resolutions, and import guide.

- **3D Models, PBR Textures & HDRIs**: [Poly Haven](https://polyhaven.com/) (CC0), [ambientCG](https://ambientcg.com/) (CC0), [Kenney Car Kit](https://kenney.nl/assets/car-kit) (CC0).
- **Audio**: [OpenGameArt](https://opengameart.org/) contributors GGBotNet, domasx2, qubodup, TinyWorlds (CC0), and Tom Haigh / audible-edge (`tires_squal_loop.wav`, CC-BY 3.0).
- **Technical & Architectural References**:
  - [`san_verde`](https://github.com/ryanfitzpatrickio/san_verde) (architectural reference for raycast vehicle suspension rig, wheel mounting, and RPM audio layering — no code copied)
  - [`overdrive-city`](https://github.com/appleweiping/overdrive-city) (MIT)
  - [`midnight-grid`](https://github.com/mikenevermiss/midnight-grid) (MIT)
  - [`raphael-drive`](https://github.com/raphaelaxiom/raphael-drive) (MIT)
