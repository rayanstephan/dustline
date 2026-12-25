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
- Soldier model: "Military_Male_03" from the [Microsoft Rocketbox avatar library](https://github.com/microsoft/Microsoft-Rocketbox), MIT licence (see `LICENSES.md`), simplified and repainted: `surfaces/soldier-0`, `-1` and `-2` are the desert, blue and red gear.
- Soldier motion: from Adobe Mixamo, taken from the three.js examples.
- Rifle and SMG: our own models.
- Shotgun and sniper shapes: Quaternius, CC0, by way of [shooter-asset-library](https://github.com/Touhid-HZ/shooter-asset-library). Their surfaces, markings and wear are our own.
- Scanned props: [Poly Haven](https://polyhaven.com/models), CC0, simplified and packed into one picture. Used: grass_medium_01 (as pictures of tufts), barrel_03, Barrel_01, exterior_aircon_unit, utility_box_02, propane_tank, old_tyre, cardboard_box_01, plastic_crate_02, plastic_monobloc_chair_01, metal_jerrycan, old_military_crate, planter_pot_clay, namaqualand_rocks_01, dry_branches_medium_01, shrub_02, concrete_road_barrier_02, large_castle_door, cement_bag, namaqualand_boulder_02, namaqualand_boulder_03, namaqualand_boulder_05, namaqualand_cliff_02, industrial_wall_lamp, metal_trash_can, wooden_ladder, rollershutter_door, ammo_box.
- Bounced light: `surfaces/light-*.webp` is worked out ahead of time from each map's shapes. After changing a map's layout, it has to be worked out again.
- Pistol: "Service Pistol" from [Poly Haven](https://polyhaven.com/models), CC0, simplified.
- Skies: kloofendal_48d_partly_cloudy_puresky, sunflowers_puresky and evening_road_01_puresky from [Poly Haven](https://polyhaven.com/hdris), CC0.
- Surface photos: [Poly Haven](https://polyhaven.com/textures), CC0. Used: rough_plaster_broken, medieval_blocks_05, gravelly_sand, sandstone_blocks_04, sandstone_blocks_05, cobblestone_floor_08, concrete_floor_02, concrete_wall_008, brown_planks_03, hessian_230, rusty_metal_02, container_side, cliff_side, blue_metal_plate, scuffed_cement, walnut_veneer, blue_painted_planks, green_rough_planks, worn_planks, wooden_garage_door, palm_tree_bark.
