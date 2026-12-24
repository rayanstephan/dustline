# Dustline

A team shooter set in a desert town. It runs in the browser on PC, phone and tablet, against bots or with friends in a private room.

There is no build step: serve this folder with any static web server and open `index.html`.

| File | What it does |
| --- | --- |
| `map.js` | Town layout, cover, weapon spots, collision and bot routes. Edit the tables at the top to change the map. |
| `sim.js` | Rules: movement, guns, pickups, bots, the four modes and three fight styles. |
| `net.js` | Private rooms over PeerJS. The host's browser runs the match. |
| `town.js`, `guns.js`, `soldier.js`, `fx.js` | Graphics and sound. |
| `main.js` | Menus, input, camera and HUD. |

When you change any file, raise every `?v=` number in `index.html` so that browsers fetch the new files together.

## Credits

- [three.js](https://threejs.org) and [PeerJS](https://peerjs.com), both MIT licensed.
- Soldier model and motion: "Vanguard" from Adobe Mixamo, taken from the three.js examples.
