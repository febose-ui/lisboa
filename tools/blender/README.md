# Blender art

Original models authored as Python and exported to `src/art/*.json`. The JSON is
committed, so the game builds without Blender. Rebuild after changing a script:

```sh
node tools/blender/build.mjs                       # every asset
node tools/blender/build.mjs hatchback --preview   # one asset, with Cycles previews in .cache/art
```

Built with Blender 5.3.1. Set `BLENDER` if the executable is not on `PATH`.

| Script          | Output                         | Used by                                                         |
| --------------- | ------------------------------ | --------------------------------------------------------------- |
| `hatchback.py`  | `hatchback.json`               | The player's private car (`src/vehicles/compact.ts`)            |
| `traffic.py`    | `traffic-*.json`               | Traffic, taxi and police shells (`src/vehicles/body.ts`)        |
| `commercial.py` | `van.json`, `bus.json`         | Delivery van and city bus (`src/vehicles/body.ts`)              |
| `crowd.py`      | `crowd.json`, `crowd-far.json` | Every pedestrian variant (`src/ai/peds/model.ts`)               |
| `two_three.py`  | `scooter.json`, `tuktuk.json`  | Scooter, tuk-tuk and their riders (`src/vehicles/visual.ts`)    |
| `belem.py`      | `belem.json`                   | Belém Tower (`src/world/landmarks/belem.ts`)                    |
| `player.py`     | `player.json`                  | Head, eyes, hair and hands (`src/player/appearance.ts`)         |
| `cast.py`       | `cast.json`                    | Amélia and Inês: heads, hair, cap (`src/player/looks.ts`)       |
| `weapons.py`    | `weapons.json`                 | Brisa P-9 and Nortada C-4 (`src/weapons/view.ts`)               |
| `gunfire.py`    | `gunfire.json`                 | Crumpled metal, starred glass and chipped stone at bullet hits  |
| `terrace.py`    | `terrace.json`                 | Café tables in the streets and the Praça                        |
| `statue.py`     | `statue.json`                  | D. José I monument (`src/stubs/lisbon-statue.ts`)               |
| `torreao.py`    | `torreao.json`                 | Both river pavilions (`src/world/landmarks/lisbon/torreoes.ts`) |
| `coachwork.py`  | shared car cage and glazing    | `hatchback.py`, `traffic.py`, `commercial.py`                   |
| `kit.py`        | shared mesh, export, preview   | every script                                                    |

Conventions:

- Model in game space: X right, Y up, forward −Z, metres.
- Material names are the part keys that the TypeScript maps to live materials.
- A name may be `group:paint`, as in `front:chrome`. Groups are fitted separately, so a
  fork can steer and a rider can get off.
- Meshes must face outwards. Cycles previews are double-sided, the game is not.
  Cars also need a downward face, because shadows are cast from back faces.
- Positions are quantised to 0.1 mm, or 1 mm for models over 3.2 m.
- Vite packs `src/art/*.json` more tightly as the game imports them (`pack-art.mjs`), without
  changing a triangle. The committed files stay as Blender wrote them.

## GLB models

`glb/` holds the scripts for the landmark, transit and street models that came from GitHub
`main`. They have their own `kit.py` and write GLB files to `src/assets/models`, which
`src/assets/city-models.ts` loads on first use:

```sh
blender --background --factory-startup --python tools/blender/glb/build.py -- bica gloria lavra tram ferry --preview .cache/art
blender --background --factory-startup --python tools/blender/glb/build.py -- santa-justa harbour fittings --preview .cache/art
blender --background --factory-startup --python tools/blender/glb/build.py -- bola --preview .cache/art
```

| GLB script        | Output            | Used by                                                     |
| ----------------- | ----------------- | ----------------------------------------------------------- |
| `glb/skyline.py`  | `santa-justa.glb` | Santa Justa tower, walkway and cabin                        |
| `glb/harbour.py`  | `harbour.glb`     | Frigate, submarine, dock and construction sites             |
| `glb/fittings.py` | `fittings.glb`    | Jerónimos, São Jorge and filling station signs              |
| `glb/bola.py`     | `bola.glb`        | Practice ball and wrist reel (`src/gameplay/leash-view.ts`) |
