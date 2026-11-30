// How many events are judged at once in one pass. The providers' own per-role limits are enforced by the judges runner.
let concurrency = 32;
export const judgeConcurrency = () => concurrency;
export function setJudgeConcurrency(value) {
  if (!Number.isInteger(value) || value < 1) throw new Error('Judge concurrency must be a positive integer');
  concurrency = value;
}

// FIFO slots are handed directly to the next waiter, including after rejection.
export function createLimiter(concurrency = judgeConcurrency()) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Judge concurrency must be a positive integer');
  let active = 0;
  const waiting = [];
  return async (work) => {
    if (active >= concurrency) await new Promise((resolve) => waiting.push(resolve));
    else active += 1;
    try { return await work(); }
    finally {
      if (waiting.length) waiting.shift()();
      else active -= 1;
    }
  };
}
