# The home route: world, player, camera (home-world)

Owner: the home-world worker. Contracts: `docs/ranked-game-home.md`. Art lives in `art/` (registries), edit mode and panels in
`edit/` and `ui/` (home-edit); this folder (everything else) builds the world they run in.

## Route and entry point

`#home/<player id>` opens that player's home (`src/main.js`: a `hashchange` router; browser Back and Forward work). While a home is
open the stage is disposed (one WebGL context at a time; `window.__ranked.scene` is `null`) and rebuilt with the same selection on the
way back. A "visit" link is added to the selected player's panel from `main.js` (a `MutationObserver`, because the panel's file belongs to
the appearance UI): "Your home" or "<Name>'s home: visit". Walking out of the front door, or Back, returns to the stage.

```js
openHome({ container, owner, me, game, reducedMotion, onExit, homeOptions? }) -> { dispose(), world, controller(), setSky(sky), ready }
```

`setSky(sky)` takes the Sky of `docs/ranked-game.md` (it can be called before the world exists; the last one is applied once it does; `main.js` calls it on every change). There is no dark / light toggle in the home any more (`onToggleScheme` is ignored): the scheme follows the sky. `homeOptions` is `{ preview, fetch }` for `loadHome` (the demo flag and the offline fetch the game was loaded with). Order inside:
`loadHome()` (`src/game/home-client.js`) -> `createWorld` -> characters (yours walks; the owner idles or sits when you visit) ->
`controller` -> HUD -> `mountHomeUi()` from `ui/index.js` (home-edit; it draws Edit and Guestbook and the panels into `.hw-ui`).
`dispose()` frees the world, the characters, the listeners and the DOM. Dev: `/?fixture=1&quiet=1#home/cleo` (yours, edit available),
`#home/ben` (visiting).

## Files

| File | What |
| --- | --- |
| `index.js` | `openHome`: loading, wiring, owner placement, edit-mode camera framing, cleanup |
| `world.js` | the three.js world and the API below (renderer, lights, rooms, objects, picking, ghost, selection) |
| `rooms.js` | room shells: instanced floor and wall tiles from the styles registry (openings cut as door lintels and window sills), frames, panes |
| `props.js` | object models from the furniture / trophy / stand registries (cloned per ref, animated ones per instance), neutral placeholder blocks, lights |
| `grid.js` | pure: placement maths, navigation (blocked cells, wall boxes, doors), A*, disc collision, seats, picking maths. Tested in `test/home-world.test.js` |
| `controller.js` | the player: click-to-move, WASD / arrows relative to the camera, sitting, lectern, front door |
| `camera-rig.js` | follow camera: drag orbit, wheel zoom, Q / E, tap detection |
| `hud.js`, `home.css`, `hud.css` | the home's HUD: whose home, Back, Work, hint line, the hover label (`hud.setTag`); the `.hw-ui` overlay for home-edit |
| `sky-look.js` | pure: a Sky -> the look (window sky colours, ambient and sun light, lamp gain / warmth / reach, what falls). Tested in `test/home-sky.test.js` |
| `sky-view.js` | the window's picture: a 64x64 pixel-art canvas texture (gradient, sun / moon, stars, clouds, rain, snow, fog, thunder flashes), shared by every window pane |

## Conventions (the rest follows `src/game/home.js`)

- World units: 1 cell = 1 unit, +x east, +z south, +y up; a space's cell `(x, z)` is world `(origin[0] + x, origin[1] + z)` at height
  `level * STOREY`. Walls stand outside the room: the inner face of wall tile is on the room's edge (`z = 0` for `n`).
- Rotation: `rot r` = `r * 90` degrees about +y (three.js); a model faces +z at rot 0, so rot 3 faces west, rot 1 east. Wall pieces face into the room.
- Floor / rug pieces are centred on their footprint; wall pieces are centred along the wall with the back on the wall plane.
- Seats: `seat.at` (centred model voxels) is where the hips go (surface + 4); the character's root stands on the floor at the seat's x / z
  facing `seat.yaw`, and `play('sit', { seat: <surface height in voxels> })` does the rest. A piece with no seat art sits at the middle of
  its footprint, surface 16 voxels up.
- Sky: `world.setSky(sky)` blends (1.8 s, at once under reduced motion) from the current `look` to `skyLook(sky)` and every frame applies it: the canvas background, the hemisphere and sun light (the sun is the moon at night, low and warm at dawn and dusk, dimmer under cloud), the lamps (gain about 0.4 by day to 1.7 at night, tinted towards fire orange and reaching further after dark, more under a dark sky) and the window picture. Windows show the sky through `rooms.js` (window openings of the room shell get a plane) and `props.js` (a furniture piece whose art has `sky: { x, y, z, origin }`, like `art/furniture/window.js`, gets one over its painted view). `world.setScheme('dark' | 'light')` still works as a fallback (night / clear day) until a real sky has been given.
- Lights (`light: { color, intensity, distance, at }`): `at` in centred model voxels; `distance` in world units, or in voxels when over 20
  (the trophies write 90, the furniture 160-300). At most 6 lights are kept (the ones nearest the middle of the first space); they flicker
  a little unless reduced motion. Their strength follows the sky (see Sky).
- Styles: floor and wall modules are `{ id, ramps, tile }`; the tile is meshed with its `ramps`, `outline: false`.
- Walls whose outside the camera is on fade out (the near two in the default view); objects mounted on them hide with them.

## World API (what edit mode uses)

`createWorld({ canvas, container, home, scheme, reducedMotion, makeFigure })` returns the world; `openHome` gives it as `handle.world`
and passes it to `mountHomeUi`.

| Member | What |
| --- | --- |
| `canvas`, `container`, `scene`, `camera`, `renderer`, `rig`, `THREE` | the pieces, for tools and tests |
| `home` (getter), `setHome(home)` | the current document; replace it and re-render what changed (rooms when a space changed, objects by uid with a signature diff, navigation, seats, lights). Emits `'home'`. Cheap to call on every edit; call it with the same document again and nothing is rebuilt |
| `pick(clientX, clientY)` | `{ object: uid \| null, space, cell: [x, z] \| null, wall: { wall, along, y } \| null, point, ground: { x, z }, wallSpace } \| null`. `cell` is the space-local floor cell under the pointer (even over objects: the cell behind a tall piece); `wall` the wall cell on a wall the camera can see (cut-away walls are skipped); `object` the nearest piece under the pointer (stand figures count as the stand) |
| `pickObjectAt(x, y)` | just the object uid |
| `setGhost(g \| null)` | `g = { kind, ref, space, at, rot, wall?, y?, loadout?, valid }`: a translucent copy tinted green (valid) or red, with its footprint cells (or wall cells) painted under it. The model is rebuilt only when `kind`, `ref` or `loadout` change |
| `setSelected(uid \| null)`, `setHover(uid \| null)` | pulsing yellow / white box lines around a piece |
| `setEditMode(bool)` | stops click-to-move and WASD (`'editmode'` event; the controller pauses), shows the floor grid, stops following the player. Left drag on empty floor still orbits |
| `setInsets({ left, right, top, bottom })`, `frameRoom(spaceId?, { animate })` | CSS px the panels cover (the view shifts so the room sits in the rest), and zoom to fit a space in what is free. `index.js` measures `.hm-panel` elements in edit mode and does both |
| `setWallMode('auto' \| 'all' \| 'none')` | wall cut-away: auto by camera side, all always shown, none always hidden |
| `setCameraView({ azimuth, polar, distance, target }, { animate })`, `rig.state()` | the camera |
| `setSky(sky)`, `setScheme('dark' \| 'light')`, `setMarker({ x, y, z } \| null)`, `setFollow(point \| null)` | scheme, the walk target ring, the follow point |
| `addCharacter(character, { shadow })` | puts a `createCharacter` in the world: `{ set(x, y, z, yaw), showShadow(bool), remove() }`; the world updates it every frame |
| `setBlockers([{ level, x, z }])` | parked characters block paths |
| `cellToWorld(space, x, z)`, `occupancy(space)`, `objectEntry(uid)`, `objectScreenPoint(uid)`, `project(x, y, z)` | helpers |
| `nav`, `seats` (getters) | navigation (`free`, `clear`, `doors`, `spaceAt`, `objectAt`) and seats |
| `onFrame(fn(dt, t))`, `onTap(fn)`, `on(event, fn)`, `onWalkBlocked(fn)` | events: `'home'`, `'editmode'`, `'walkBlocked'` |
| `resize()`, `dispose()` | |

Pointer rules: the camera rig listens on the canvas; a press that does not move is a tap (`onTap`, ignored in edit mode). home-edit swallows
presses that hit a piece (capture phase on `window`) so those never start an orbit.

## Interaction: stands, trophies, hover

- Click a seat, the lectern, an armor stand or a trophy: the character walks to a free cell beside it (or uses it at once when close) and faces it. Seats sit, the lectern calls `onGuestbook`, stands and trophies call `onUse({ kind, uid, obj })`, which `index.js` forwards to `ui.openStand(uid)` / `ui.openTrophy(uid)`.
- Hover over any of those (or the front door) shows the pointer cursor, the white box outline and a small label next to the pointer (`controller` `onHover` -> `hud.setTag`).
- Owner: the stand opens the outfit dialog (`ui/stand-dialog.js`, with `onSave`: it saves the whole home through `client.save` and stays open, with the message, if that fails; a conflict is retried once on the refreshed copy); the trophy card (`ui/trophy-card.js`) offers every earned trophy not placed elsewhere (swap) and Put away (it stays earned and is placeable again from the edit catalog). Visitors: `ui/stand-card.js` (read-only outfit: item, slot, rarity, how it was earned) and the trophy's story (which boss or season, when, by whom). The data is built by `edit/cards.js` (pure, `test/home-cards.test.js`). Edit mode is unchanged and these are off while editing.

## Layout of the panels

`index.js` measures the HUD bar, the Guestbook / Edit home buttons and the hint line, and sets `--hm-left`, `--hm-top-l`, `--hm-top-r`, `--hm-bottom` on the home root; `ui/home-ui.css` places the edit toolbar, dock, inspector, guestbook and status line with them, so nothing overlaps the bars. The guestbook panel is as tall as its content up to the free height; only its entries scroll.

## Player and camera

- Click the floor: A* on the grid (8 neighbours, no corner cutting, then straightened by line of sight for the body's radius), a
  ring marks the target. WASD or the arrows move relative to the camera (they cancel a path; the character slides along furniture
  and walls). Click a chair, sofa or stool (a seat piece) to walk up and sit; any key or click stands you up (Escape too). Click the
  lectern to walk up and call `ui.openGuestbook()`. Click in front of the front door (or walk out) to leave.
- The follow camera glides after the player, blended 40% toward the middle of the room; drag orbits (azimuth free, polar 0.3-1.38 rad),
  the wheel zooms (4.5-22 units), Q / E turn. Reduced motion: no glides, no flicker, no idle animation of props.
- Clips: `walk` (told its ground speed every frame), `sit`, `idle`. A character without a clip falls back to idle.

## Known gaps

- One storey: spaces with another `level` build and place correctly, but there are no stairs, so you cannot walk between levels.
- Characters hidden behind tall furniture are not shown through it (no x-ray).
- Doors between spaces work in navigation (`openings[].to`), but no v1 home has a second room, so it is only tested in `test/`.
