const budgetMs = 1000 / 120;

function distribution(values) {
  values.sort((a, b) => a - b);
  const p = fraction => values[Math.ceil(values.length * fraction) - 1];
  return { p50: p(0.5), p95: p(0.95), p99: p(0.99), max: values.at(-1) };
}

// Call once after each Village frame. The first callback after warm-up
// establishes a baseline, never an interval spanning setup or warm-up.
export function createSample({ warmupMs, durationMs }) {
  const intervals = [], active = [], render = {};
  const fields = ['total', 'local', 'peers', 'detailed', 'instanced', 'calls', 'triangles'];
  for (const field of fields) render[field] = { min: Infinity, max: -Infinity };
  let first, start, last, previous, frame;
  let distance = 0, walkingFrames = 0, staleFrames = 0;
  return (now, activeMs, stats, pose) => {
    first ??= now;
    if (now - first < warmupMs) return;
    start ??= now;
    if (last !== undefined) {
      intervals.push(now - last);
      active.push(activeMs);
      distance += Math.hypot(pose.x - previous.x, pose.z - previous.z);
      if (pose.mode === 'walk') walkingFrames++;
      if (stats.frame === frame) staleFrames++;
      for (const key of fields) {
        const range = render[key];
        range.min = Math.min(range.min, stats[key]);
        range.max = Math.max(range.max, stats[key]);
      }
    }
    frame = stats.frame;
    previous = pose;
    last = now;
    const elapsedMs = now - start;
    if (elapsedMs < durationMs) return;
    const frames = intervals.length;
    const estimatedMissedSlots = intervals.reduce((n, ms) => n + Math.max(0, Math.round(ms / budgetMs) - 1), 0);
    return {
      warmupMs: start - first, elapsedMs, frames, fps: frames * 1000 / elapsedMs,
      intervalMs: distribution(intervals), activeMs: distribution(active),
      activeTotalMs: active.reduce((sum, ms) => sum + ms, 0),
      budgetMs, overBudget: intervals.filter(ms => ms > budgetMs).length,
      gapsOverThreeSlots: intervals.filter(ms => ms > 3 * budgetMs).length,
      estimatedMissedSlots, estimatedSlotCoverage: frames / (frames + estimatedMissedSlots),
      distance, walkingFrames, render, staleFrames: frame === undefined ? null : staleFrames,
    };
  };
}
