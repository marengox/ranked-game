// Room to see the Challenger banner from the Gate without changing the
// normal walking view. All camera-dependent scenery uses the same orbit.
export const MAX_ORBIT = 34;

// Cover the clear-day haze, the camera offset, a building corner and one
// step between refreshes. Each layer can refresh independently of the rest.
const STEP = 8, REACH = 96 + MAX_ORBIT + 8 + STEP;

export function createStreetWindow() {
  let anchorX = Infinity, anchorZ = Infinity;
  const distanceSq = (x, z) => (x - anchorX) ** 2 + (z - anchorZ) ** 2;
  return {
    follow({ x = 0, z = 0 } = {}) {
      if (distanceSq(x, z) < STEP ** 2) return false;
      anchorX = x;
      anchorZ = z;
      return true;
    },
    contains({ x, z }) { return distanceSq(x, z) <= REACH ** 2; },
  };
}
