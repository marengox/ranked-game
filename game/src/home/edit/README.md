# Home edit mode and panels (home-edit)

Owner: the home-edit worker. The saved Home comes from `src/game/home-client.js`; the editor owns the private working copy.

## Entry point (for home-world)

```js
import { mountHomeUi } from './ui/index.js';
const ui = mountHomeUi({ container, world, client, game, me, owner, reducedMotion, preview });
// ui.openGuestbook() (lectern click), ui.startEdit() (async: refreshes the client first), ui.stopEdit(), ui.dispose(), ui.state()
```

- `container`: the overlay (pointer-events:none); the UI's own widgets take the pointer. Its buttons (Guestbook, and Edit home for the owner) sit top right.
- `world`: `{ canvas, home, setHome(home), level, setLevel(level), frameRoom(space, { animate }), pick(x, y) -> { object, space, cell, wallSpace, wall: { wall, along, y } } | null, setGhost(g|null), setEditMode(bool), setSelected(uid|null) }`.
  The ghost is `{ kind, ref, space, at, rot, wall?, y?, loadout?, valid }`. While a piece is in hand the world is given the home without it.
  Edit mode needs the pointer on `world.canvas`: the UI listens in the capture phase on `window` and swallows a press only when it hits a piece or a piece is in hand (so empty-floor drags still orbit).
- `client`: the `loadHome()` result (`src/game/home-client.js`). Used: `home`, `earned`, `guestbook`, `canEdit`, `save`, `sign`, `removeEntry`, `refresh`, `on('change')`.
- `game.inventory`: read as `{ [playerId]: entries }` (an array also works) for the owner's permanent rank grants and stand items.

## Building

In Edit Home, choose Build and add one of the available plans to the private draft. `editor.plans()` projects the shared `estatePlans` and `buildEstate` results, including exact preview footprints and blocked doors. `editor.build(id)` rechecks the grant and layout before adding one undo step. Save makes the plan permanent.

The floor and room picker, Build's room list and canvas picks change the active space. `editor.selectRoom(id)` keeps a held piece in hand for moves between floors. The Room tab and keyboard placement target the selected space. Outdoors, only the floor has a finish.

A rebase keeps the longer compatible plan and merges finishes and objects separately. If tabs chose different plans, the draft stays private until the owner accepts the saved plan. Move pieces from draft-only rooms to a shared room before accepting. If a merge blocks a passage, overlaps pieces, exceeds a furniture limit or places the same trophy twice, Keep Draft preserves the entire layout for repair after reload. Save still rejects it until fixed.

## Leaving and returning

Call `await ui.canLeave(signal)` for navigation away from Home, not when opening Work over it. On false, keep the scene. On true, edits are locked through admission. Abort the same signal on failure or supersession to unlock the room; call `ui.dispose()` on departure. `ui.stopEdit()` explicitly discards unsubmitted edits, so it is not a replacement for disposal.

Pass the same `preview` flag to the UI and the Home client. Only the owner restores a draft, automatically on mount. A checkpoint lives in this tab's `sessionStorage` under the player, live/demo mode and server/local source. It stores the document, revision and pending submission or unresolved comparison, not hover state or the undo stack. Recovery merges with the latest Home and starts a new undo history. Keep Draft vetoes departure if storage fails. A submitted save can still finish after Discard.

## Files

| Path | What |
| --- | --- |
| `edit/placement.js` | pure: snapping a pick to cells and wall cells, rotation, nudging, `evaluate` (validateHome on the candidate plus editor-only rules), add/replace/remove, styles, stand loadouts |
| `edit/history.js` | pure undo/redo snapshots, dirty against the saved state |
| `edit/merge.js` | revision-aware saving, three-way comparison and bounded retry |
| `edit/drafts.js` | owner-only session storage and pending submission recovery |
| `ui/leave-dialog.js` | abortable Save, Keep Draft, Discard or Stay prompt |
| `edit/catalog.js` | pure catalog grouping: furniture by category, trophies earned and not in the home, the stand (limit), room styles |
| `edit/stand.js` | pure stand slots, owned choices per slot, preview loadout |
| `edit/editor.js` | the controller: working copy, piece in hand, selection, save with readable errors; drives the world through the adapter |
| `ui/index.js` | `mountHomeUi` |
| `ui/build-menu.js` | Build plan cards, candidate footprints and floor picker options |
| `ui/edit-view.js` | toolbar, catalog dock, inspector, status, pointer and keyboard input |
| `ui/stand-dialog.js`, `ui/stand-view.js` | the outfit dialog and its mannequin preview |
| `ui/guestbook.js` | the guestbook panel |
| `ui/thumbs.js` | catalog thumbnails from the art registries, style swatches from the style tiles, a drawn placeholder block when art is missing |
| `ui/home-ui.css` | styles, themed by the HUD variables |
| `ui/dev.html`, `dev-main.js`, `dev-world.js` | dev page with a single-room stand-in (use the actual Home for multi-floor QA): `/src/home/ui/dev.html?owner=cleo&me=cleo&edit=1` (`&scheme=light`, `&theme=glacier`, `&book=1`, `&reset=1`) |

## Editor rules beyond `validateHome` (editor only, not server rules)

- Floor pieces keep the cells in front of doors free; rugs are exempt.
- `againstWall` pieces (the fireplace) stand with their back flush to a wall and swing to the nearest wall while placing.
- The guestbook lectern can be moved but not removed. Trophies can be removed and placed again from the catalog.

## Keys

R rotate, Delete remove, Escape put the piece back / clear the selection / ask to cancel, arrows nudge the selection, Ctrl or Cmd+Z undo,
Shift+Ctrl+Z or Ctrl+Y redo, Ctrl or Cmd+S save, Shift while dropping keeps placing the same piece, Enter on a catalog card places it on the first free spot.

## Extension of the stand art contract

The stand view and thumbnails read `figureAt` / `figureHeight` / `voxel` from `art/stand.js` (documented there) to seat the mannequin.
