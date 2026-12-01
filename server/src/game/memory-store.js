// The game's state (grants, loadouts, seen, appearances, portraits, locations, homes, guestbook) in memory, for ?demo=1 and for running without a database: the same interface as pg-store.js,
// never touching a database. Lost on restart. The event log keeps the last maxEvents events (older ones, and their
// idempotency keys, are dropped); the derived state is kept in full. Also the target of replay() in the tests.
const clone = (s) => ({
  head: s.head, events: [...s.events], grants: new Map(s.grants), choices: new Map(s.choices), seen: new Map(s.seen),
  appearances: new Map(s.appearances), portraits: new Map(s.portraits), homes: new Map(s.homes), guestbook: new Map(s.guestbook), locations: new Map(s.locations),
});

export class MemoryGameStore {
  constructor({ maxEvents = 2000 } = {}) {
    this.maxEvents = maxEvents;
    this.s = { head: 0, events: [], grants: new Map(), choices: new Map(), seen: new Map(), appearances: new Map(), portraits: new Map(), homes: new Map(), guestbook: new Map(), locations: new Map() };
  }
  // Writes are serialised by the game service; this only has to undo a failed action.
  async tx(work) {
    const before = clone(this.s);
    try { return await work(this); } catch (error) { this.s = before; throw error; }
  }

  async head() { return this.s.head; }
  async lockHead() { return this.s.head; }
  async setHead(version) { this.s.head = version; }

  async eventByKey(key) { return this.s.events.find((e) => e.key === key) ?? null; }
  async appendEvent(e) {
    this.s.events.push(structuredClone(e));
    if (this.s.events.length > this.maxEvents) this.s.events.splice(0, this.s.events.length - this.maxEvents);
  }
  async countEvents({ actor, type, week }) { return this.s.events.filter((e) => e.actor === actor && e.type === type && e.week === week).length; }
  async events({ since = 0, limit = 1000 } = {}) { return this.s.events.filter((e) => e.version > since).slice(0, limit).map((e) => structuredClone(e)); }

  async hasGrants() { return this.s.grants.size > 0; }
  async hasGrant(player, item) { return this.s.grants.has(`${player}|${item}`); }
  async grants() {
    return [...this.s.grants.values()].sort((a, b) => a.week.localeCompare(b.week) || a.player.localeCompare(b.player) || a.item.localeCompare(b.item)).map((g) => ({ ...g }));
  }
  async insertGrant({ player, item, week, reason, version }) {
    const k = `${player}|${item}`;
    if (!this.s.grants.has(k)) this.s.grants.set(k, { player, item, week, reason, version });
  }

  async choices(player = null) {
    return [...this.s.choices.values()].filter((c) => !player || c.player === player)
      .sort((a, b) => a.player.localeCompare(b.player) || a.slot.localeCompare(b.slot)).map((c) => ({ ...c }));
  }
  async loadoutVersion(player) { return Math.max(0, ...(await this.choices(player)).map((c) => c.version)); }
  async setChoice({ player, slot, item, version }) { this.s.choices.set(`${player}|${slot}`, { player, slot, item, version }); }

  async seen(player) { return [...this.s.seen.values()].filter((x) => x.player === player).map((x) => x.item).sort(); }
  async addSeen({ player, items, version }) {
    for (const item of items) if (!this.s.seen.has(`${player}|${item}`)) this.s.seen.set(`${player}|${item}`, { player, item, version });
  }

  async appearances() { return [...this.s.appearances.values()].map((a) => structuredClone(a)); }
  async appearance(player) { const a = this.s.appearances.get(player); return a ? structuredClone(a) : null; }
  async appearanceVersion(player) { return this.s.appearances.get(player)?.version ?? 0; }
  async setAppearance({ player, appearance, version }) { this.s.appearances.set(player, { player, appearance: structuredClone(appearance), version }); }

  async portraits() { return [...this.s.portraits.values()].map(({ png, ...rest }) => ({ ...rest })).sort((a, b) => a.player.localeCompare(b.player)); }
  async portrait(player) { const p = this.s.portraits.get(player); return p ? { ...p, png: Buffer.from(p.png) } : null; }
  async setPortrait({ player, look, png, sha, version }) { this.s.portraits.set(player, { player, look, sha, png: Buffer.from(png), version }); }

  async homes() { return structuredClone([...this.s.homes.values()]); }
  async home(player) { const h = this.s.homes.get(player); return h ? structuredClone(h) : null; }
  async homeVersion(player) { return this.s.homes.get(player)?.version ?? 0; }
  async setHome({ player, home, placed, version }) { this.s.homes.set(player, { player, home: structuredClone(home), placed: [...placed], version }); }

  async locations() { return [...this.s.locations.values()].map((l) => ({ ...l })).sort((a, b) => a.player.localeCompare(b.player)); }
  async location(player) { const l = this.s.locations.get(player); return l ? { ...l } : null; }
  async setLocation({ player, lat, lon, source, version }) { this.s.locations.set(player, { player, lat, lon, source, version }); }

  // Newest first. id = the version of the event that signed.
  async guestbook(host, { limit = 200 } = {}) {
    return [...this.s.guestbook.values()].filter((e) => e.host === host).sort((a, b) => b.id - a.id).slice(0, limit).map((e) => ({ ...e }));
  }
  async guestbookEntry(id) { const e = this.s.guestbook.get(id); return e ? { ...e } : null; }
  async addGuestbook({ host, by, text, version, at }) { this.s.guestbook.set(version, { id: version, host, by, text, at }); }
  async removeGuestbook(id) { this.s.guestbook.delete(id); }
  // Signs by actor in host's book since a time (from the log, so deleting entries does not reset the limit).
  async countSigns({ actor, host, since }) {
    return this.s.events.filter((e) => e.type === 'guestbook.sign' && e.actor === actor && e.payload.host === host && e.at > since).length;
  }
}
