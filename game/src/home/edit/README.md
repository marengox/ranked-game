# Home edit mode and panels (home-edit)

Owner: the home-edit worker. Contracts: `docs/ranked-game-home.md`. Nothing here changes the game's contracts.

## Entry point (for home-world)

```js
import { mountHomeUi } from './ui/index.js';
const ui = mountHomeUi({ container, world, client, game, me, owner, reducedMotion });
// ui.openGuestbook() (lectern click), ui.startEdit() (async: refreshes the client first), ui.stopEdit(), ui.dispose(), ui.state()
```

- `container`: the overlay (pointer-events:none); the UI's own widgets take the pointer. Its buttons (Guestbook, and Edit home for the owner) sit top right.
- `world`: `{ canvas, home, setHome(home), pick(x, y) -> { object, space, cell, wall: { wall, along, y } } | null, setGhost(g|null), setEditMode(bool), setSelected(uid|null) }`.
  The ghost is `{ kind, ref, space, at, rot, wall?, y?, loadout?, valid }`. While a piece is in hand the world is given the home without it.
  Edit mode needs the pointer on `world.canvas`: the UI listens in the capture phase on `window` and swallows a press only when it hits a piece or a piece is in hand (so empty-floor drags still orbit).
- `client`: the `loadHome()` result (`src/game/home-client.js`). Used: `home`, `earned`, `guestbook`, `canEdit`, `save`, `sign`, `removeEntry`, `refresh`, `on('change')`.
- `game.inventory`: read as `{ [playerId]: entries }` (an array also works) for the owner's items (armor stands).

## Files

| Path | What |
| --- | --- |
| `edit/placement.js` | pure: snapping a pick to cells and wall cells, rotation, nudging, `evaluate` (validateHome on the candidate plus editor-only rules), add/replace/remove, styles, stand loadouts |
| `edit/history.js` | pure undo/redo snapshots, dirty against the saved state |
| `edit/catalog.js` | pure catalog grouping: furniture by category, trophies earned and not in the home, the stand (limit), room styles |
| `edit/stand.js` | pure stand slots, owned choices per slot, preview loadout |
| `edit/editor.js` | the controller: working copy, piece in hand, selection, save with readable errors; drives the world through the adapter |
| `ui/index.js` | `mountHomeUi` |
| `ui/edit-view.js` | toolbar, catalog dock, inspector, status, pointer and keyboard input |
| `ui/stand-dialog.js`, `ui/stand-view.js` | the outfit dialog and its mannequin preview |
| `ui/guestbook.js` | the guestbook panel |
| `ui/thumbs.js` | catalog thumbnails from the art registries, style swatches from the style tiles, a drawn placeholder block when art is missing |
| `ui/home-ui.css` | styles, themed by the HUD variables |
| `ui/dev.html`, `dev-main.js`, `dev-world.js` | dev page with a stand-in world: `/src/home/ui/dev.html?owner=cleo&me=cleo&edit=1` (`&scheme=light`, `&theme=glacier`, `&book=1`, `&reset=1`) |

## Editor rules beyond `validateHome` (editor only, not server rules)

- Floor pieces keep the cells in front of doors free; rugs are exempt.
- `againstWall` pieces (the fireplace) stand with their back flush to a wall and swing to the nearest wall while placing.
- The guestbook lectern can be moved but not removed. Trophies can be removed and placed again from the catalog.

## Keys

R rotate, Delete remove, Escape put the piece back / clear the selection / ask to cancel, arrows nudge the selection, Ctrl or Cmd+Z undo,
Shift+Ctrl+Z or Ctrl+Y redo, Ctrl or Cmd+S save, Shift while dropping keeps placing the same piece, Enter on a catalog card places it on the first free spot.

## Extension of the stand art contract

The stand view and thumbnails read `figureAt` / `figureHeight` / `voxel` from `art/stand.js` (documented there) to seat the mannequin.
