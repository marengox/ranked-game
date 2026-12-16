// Ground taps and keyboard steps use the same district collision disc. A path
// may cross a shoreline; checking an edge must never change the current ride.
const SPEED = { swim: 2.75, boat: 7.5, mount: 8.5 };

export function createMobility({ district, notify }) {
  let borrowed;
  const clear = (x, z) => district.clear(x, z);
  const water = (x, z) => district.ground?.(x, z) === 'water';

  // Commit only at the player's actual position, after each accepted substep.
  function travel(x, z) {
    const wet = water(x, z);
    if (borrowed && wet !== (borrowed === 'boat')) {
      borrowed = undefined;
      notify?.(wet ? 'Your horse heads back to the stable.' : 'You beach the skiff.');
    }
    return borrowed ?? (wet ? 'swim' : undefined);
  }

  function ride(x, z) {
    if (!clear(x, z) || water(x, z)) return false;
    borrowed = 'mount';
    return true;
  }

  // Gullhaven opens south (+Z). Find a berth along the open face of the
  // three-cell pier, checking the way to it as well as the skiff's draft.
  function berth(x, z, offset) {
    for (let i = 0; i <= 4; i++) {
      if (!clear(x + i * offset / 4, z)) return null;
    }
    const center = x + offset;
    let stern;
    for (let distance = 0.25; distance <= 5; distance += 0.25) {
      const row = z + distance;
      if (!clear(center, row)) return null;
      if (stern == null && !water(center, row)) continue;
      stern ??= row;
      // The 1.25 by 2.5 hull must fit in contiguous water. Sample more
      // closely than the district's collision diameter, even between rails.
      for (let side = -0.625; side <= 0.625; side += 0.25) {
        if (!water(center + side, row) || !clear(center + side, row)) return null;
      }
      if (row - stern >= 2.5) return { x: center, z: stern + 1.25, yaw: 0 };
    }
    return null;
  }

  function launchBoat({ x, z }) {
    for (const offset of [0, -1, 1]) {
      const spot = berth(x, z, offset);
      if (spot) {
        borrowed = 'boat';
        return spot;
      }
    }
    notify?.('No clear water beside the pier.');
    return null;
  }

  return {
    travel, clear, ride, launchBoat,
    speed(x, z) { return SPEED[travel(x, z)] ?? 4; },
    dismount() {
      if (!borrowed) return false;
      borrowed = undefined;
      return true;
    },
    reset() { borrowed = undefined; },
  };
}
