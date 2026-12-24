# Dustline

A team shooter with three maps, seven modes and up to 16 fighters. It runs in the browser on PC, phone and tablet, against bots or with friends in a private room.

There is no build step: serve this folder with any static web server and open `index.html`.

| File | What it does |
| --- | --- |
| `maps.js` | The three map layouts as tables: buildings, cover, bomb sites and points. Edit these to change a map or add one. |
| `map.js` | Loads a layout and works out collision, sight lines, weapon spots and bot routes. |
| `sim.js` | Rules: movement, guns, pickups, bots, modes, fight styles, twists, kill streaks and storms. |
| `net.js` | Private rooms over PeerJS. The host's browser runs the match. |
| `town.js`, `guns.js`, `soldier.js`, `fx.js` | Graphics and sound. |
| `surfaces/` | Photo textures. `name-size.webp` is the picture and `name-n-size.webp` its normal map. The `PHOTOS` table in `town.js` sets how each one is used. |
| `main.js` | Menus, input, camera and HUD. |

When you change any file, raise every `?v=` number in `index.html` so that browsers fetch the new files together.

## Credits

- [three.js](https://threejs.org) and [PeerJS](https://peerjs.com), both MIT licensed.
- Soldier model and motion: "Vanguard" from Adobe Mixamo, taken from the three.js examples. Its textures are repainted: `surfaces/soldier-0`, `-1` and `-2` are the desert, blue and red gear.
- Pistol: "Service Pistol" from [Poly Haven](https://polyhaven.com/models), CC0, simplified.
- Skies: kloofendal_48d_partly_cloudy_puresky, sunflowers_puresky and evening_road_01_puresky from [Poly Haven](https://polyhaven.com/hdris), CC0.
- Surface photos: [Poly Haven](https://polyhaven.com/textures), CC0. Used: rough_plaster_broken, medieval_blocks_05, gravelly_sand, sandstone_blocks_04, sandstone_blocks_05, cobblestone_floor_08, concrete_floor_02, concrete_wall_008, brown_planks_03, hessian_230, rusty_metal_02, container_side, cliff_side, blue_metal_plate, scuffed_cement, walnut_veneer.
