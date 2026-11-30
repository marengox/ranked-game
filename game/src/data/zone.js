// The company's time zone: the game day, the week close and dates on the WORK tab follow it. The board names it
// (board.zone, an IANA name such as 'Europe/Berlin', from the company settings); until a board says otherwise it is the
// original default. Pure (no DOM), so node tests cover it.

export const DEFAULT_ZONE = 'America/Los_Angeles';
let zone = DEFAULT_ZONE;

const valid = (z) => { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch { return false; } };

export const gameZone = () => zone;
// Returns true when the zone changed. An unknown or missing name keeps the current zone.
export function setGameZone(next) {
  if (typeof next !== 'string' || !next || next === zone || !valid(next)) return false;
  zone = next;
  return true;
}
export const zoneOfBoard = (board) => board?.zone ?? board?.timeZone ?? board?.season?.zone ?? null;
// 'PT', 'CET', 'GMT+1', ...: the zone's short name at that instant.
export const zoneAbbr = (at = new Date(), z = zone) => new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'short' }).formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName')?.value ?? z;
