# Village replay (local Vite only)

From the repo root, with the normal dependencies already present:

```sh
npm run dev -w game -- --host 127.0.0.1 --port 5174 --strictPort
```

Open **one** of these in a foreground Chrome tab:

- [Roam](http://127.0.0.1:5174/play/bench/village.html?mode=roam) — walk from the fountain across the bridge, past Homes to the lakeside market and pier, then reverse. Eight moving neighbours along the way.
- [Square](http://127.0.0.1:5174/play/bench/village.html?mode=square) — walk side to side at the edge of the square. A high, zoomed-out camera frames self and 499 moving neighbours.

Each URL starts a new trial: 10 seconds to warm up, then 120 seconds of sampling. Append `&seconds=10` for a smoke test only (integer 1–600). The scene and inputs continue after completion. Close the tab before starting a second trial.

Both modes call `openVillage` with the same `demo` district, 500 addresses, fixed daytime storm (strength 0.7), regular lighting, shadows and motion. Cleo and three neighbours come from the bundled board; generated residents have unique IDs, distinct catalog-based appearances and varied torso gear. The page sends drag, wheel and WASD events to the normal controls and full moving snapshots to `setPeers` at 150 ms steps, skipping obsolete packets after stalls. No server login, API, saved data, remote assets, extra renderer or production entry point. This tests one client, **not** presence transport or 500 browsers.

## Independent trials

1. Pin the checkout, OS, Chrome build, GPU driver, power profile and display configuration. Record them with the results. On the Ryzen 7 7840U / Radeon 780M laptop, plug into AC, enable hardware acceleration and verify the display and Chrome actually run at 120 Hz. Confirm the selected GPU, not a software fallback. On the available Mac, repeat separately on AC and record the actual Mac model, GPU, browser and refresh mode (including variable refresh). A 60 Hz or variable-rate run is diagnostic, not evidence for the laptop.
2. Use one visible window at 100% zoom; keep viewport and display scaling constant. The WebGL drawing buffer must be **1600 × 900**, even on Retina. CSS scales the preview to fit. Close DevTools, overlays, screen capture and unrelated workloads. Don't interact, resize, hide, switch tabs or edit files while sampling. Let temperatures settle between runs.
3. For each mode on each device collect three independent cold/warm pairs. Start Chrome with a fresh disposable profile for each cold run, then reload the same page with the same cache for warm. Alternate the order of the modes across pairs. Both run the full warm-up. Record `startupMs` separately (module execution through first scene draw, not page download). Save each result, not just the best run.
4. Read the summary and expand **Trial JSON** after sampling. For automation wait for `document.body.dataset.status` to be `complete` or `error`, then read `JSON.parse(document.querySelector('#result').textContent)`. Reject errors, nonempty `issues`, incorrect buffer or renderer, stalled movement or missing actors. Check `render.total` min and max (9 or 500 including self), `render.peers`, `staleFrames`, `walkingFrames` and `distance`. A complete trial is **not** a performance pass.

## Interpretation

- `fps` is RAF intervals divided by sampled wall seconds. `intervalMs` uses successive browser RAF timestamps. `activeMs` brackets Village's draw callback between two ordered RAF callbacks using `performance.now()`. It includes intervening work and stalls, not the entire main thread, asynchronous GPU execution or actual display presentation. Snapshot generation/ingestion runs after that bracket and still affects cadence. Percentiles are nearest-rank.
- `overBudget` counts intervals strictly above 1000/120 ms; timestamp rounding alone can cause misses. `estimatedMissedSlots` sums `max(0, round(interval / budget) - 1)`; `estimatedSlotCoverage` and `gapsOverThreeSlots` are diagnostics against **120 Hz**, not measured presentation.
- `render` reports min/max participant counts from the actor module and Three's per-render calls and triangles. Counts are scene representations, not unoccluded pixels; one draw can include many instances. `staleFrames` checks for repeated renderer frame numbers. `node --test game/test/village-bench.test.js` checks projection of feet and heads through the real camera and the walk through the real input module, without WebGL.
- The full #124 gate still requires separately instrumented production runs, controlled network conditions, main-thread and presentation traces, and valid GPU timers or hardware traces. Check CPU/GPU p95 against 5.5/6.5 ms, p99 within one refresh, at least 99% of presentation slots and no gap over three slots. GPU cost is unverified here; renderer identity is not a timing. This fixed replay does not test zoom transitions during sampling, picking, mobile or live network delivery.
