// The words of the Slack feed, per season theme (src/game's world.js: haunted, glacier, meadow, volcano).
// Pure data: a small pool of phrasings per kind, picked by a hash of the event key (format.js), so a retry says the same thing.
// Placeholders: {who} {what} {foe} (the boss, lower-case article) {Foe} {rank} {goal} {item} {lp}. Values are filled in already escaped.

export const STYLE = Object.freeze({
  haunted: {
    label: 'Haunted tower',
    icons: { work: '⚔️', outreach: '🕯️', promo: '🦇', goal: '💀', boss: '👻', item: '🗝️', daily: '🌙', season: '🏚️', month: '🌑', mvp: '👑', team: '🕸️' },
    work: [
      '{who} lands {what} on {foe}',
      '{Foe} staggers as {who} lands {what}',
      '{who} banishes a spectre with {what}',
      'Candles gutter as {who} lands {what} in the tower',
    ],
    outreach: [
      '{who} knocks on a haunted door and lands {what}',
      'A ghost answers {who} with {what}',
      '{who} lights a lantern with {what}',
      '{Foe} stirs as {who} lands {what}',
    ],
    promo: ['{who} rises from the crypt to *{rank}*', '{who} climbs the tower: *{rank}*', 'The bells toll for {who}: promoted to *{rank}*'],
    goal: ['A seal breaks on {foe}: “{goal}”', '{Foe} shrieks as a goal falls: “{goal}”', 'One chain less on {foe}: “{goal}”'],
    boss: ['{Foe} crumbles to dust!', '{Foe} is banished from the tower!', 'The tower is quiet: {foe} is gone!'],
    item: ['{who} pulls *{item}* from the dark', '{who} claims *{item}*', 'The crypt gives up *{item}* to {who}'],
    daily: ['The tower falls quiet. The day in the crypt:', 'Midnight over the tower. Tonight’s tally:', 'The candles burn low. Today’s tally:'],
    seasonStart: ['The tower doors creak open', 'Fog rolls in: a new hunt begins'],
    seasonEnd: ['The last bell tolls in the tower', 'The haunting is over'],
    month: ['{Foe} wakes in the tower', '{Foe} rises from its tomb', 'Something stirs upstairs: {foe}'],
  },
  glacier: {
    label: 'Frozen peak',
    icons: { work: '🧊', outreach: '🎿', promo: '🏔️', goal: '❄️', boss: '🥶', item: '💎', daily: '🌨️', season: '🏔️', month: '🌬️', mvp: '👑', team: '⛄' },
    work: [
      '{who} chips {foe} with {what}',
      'Ice cracks under {foe} as {who} lands {what}',
      '{who} carves a new path up the peak with {what}',
      '{Foe} shivers as {who} lands {what}',
    ],
    outreach: [
      '{who} sets a line up the slope with {what}',
      'The wind carries {what} to {who}',
      '{who} plants a flag with {what}',
      '{Foe} creaks as {who} lands {what}',
    ],
    promo: ['{who} reaches a higher ridge: *{rank}*', '{who} breaks through the ice into *{rank}*', 'New altitude: {who} is *{rank}*'],
    goal: ['A crack runs through {foe}: “{goal}”', '{Foe} loses a shard: “{goal}”', 'The ice gives way: “{goal}”'],
    boss: ['{Foe} shatters!', '{Foe} cracks and falls into the gorge!', 'The peak is clear: {foe} is down!'],
    item: ['{who} chips *{item}* out of the ice', '{who} claims *{item}*', 'The glacier gives up *{item}* to {who}'],
    daily: ['Night falls on the peak. The day on the ice:', 'The wind drops over the glacier. Today’s tally:', 'Snow settles on the camp. Today’s tally:'],
    seasonStart: ['The pass opens: a new climb begins', 'Fresh snow, fresh tracks'],
    seasonEnd: ['The summit is behind us', 'The thaw is coming'],
    month: ['{Foe} wakes beneath the ice', '{Foe} breaks through the snow', 'The ice groans: {foe} is here'],
  },
  meadow: {
    label: 'Meadow route',
    icons: { work: '🌿', outreach: '🌼', promo: '🌱', goal: '🌷', boss: '🌪️', item: '🍀', daily: '🌅', season: '🌸', month: '🦋', mvp: '👑', team: '🐝' },
    work: [
      '{who} tends the route with {what}',
      '{who} lands {what}; {foe} wilts',
      'Petals scatter as {who} lands {what}',
      '{Foe} rustles as {who} lands {what}',
    ],
    outreach: [
      '{who} waves across the field and lands {what}',
      'A bee brings {who} {what}',
      '{who} plants a seed with {what}',
      '{Foe} sways as {who} lands {what}',
    ],
    promo: ['{who} blooms into *{rank}*', '{who} crosses the ridge into *{rank}*', 'Fresh growth: {who} reaches *{rank}*'],
    goal: ['{Foe} loses a root: “{goal}”', 'A thorn pulled from the route: “{goal}”', '{Foe} bends: “{goal}”'],
    boss: ['{Foe} is cleared from the route!', '{Foe} withers away!', 'Blue sky again: {foe} is down!'],
    item: ['{who} picks up *{item}*', '{who} finds *{item}* in the clover', 'The meadow gives *{item}* to {who}'],
    daily: ['Dusk over the meadow. The day on the route:', 'The fireflies are out. Today’s tally:', 'The grass cools. Today’s tally:'],
    seasonStart: ['The gate to the meadow swings open', 'Spring is in the air: a new route begins'],
    seasonEnd: ['The last bloom has fallen', 'The meadow turns gold'],
    month: ['{Foe} stirs in the tall grass', '{Foe} blows in over the hills', 'The wind shifts: {foe} arrives'],
  },
  volcano: {
    label: 'Volcanic cavern',
    icons: { work: '🔥', outreach: '🌋', promo: '🌋', goal: '🧨', boss: '🐲', item: '💠', daily: '🌇', season: '🌋', month: '☄️', mvp: '👑', team: '🪨' },
    work: [
      '{who} hammers {foe} with {what}',
      'Sparks fly as {who} forges {what}',
      '{Foe} roars as {who} lands {what}',
      '{who} cools the lava with {what}',
    ],
    outreach: [
      '{who} opens a vent with {what}',
      'A drumbeat from the deep as {who} lands {what}',
      '{who} strikes a spark with {what}',
      '{Foe} rumbles as {who} lands {what}',
    ],
    promo: ['{who} forges ahead to *{rank}*', '{who} erupts into *{rank}*', 'Rising heat: {who} reaches *{rank}*'],
    goal: ['{Foe} loses a scale: “{goal}”', 'The cavern shakes: “{goal}”', 'A vent goes cold: “{goal}”'],
    boss: ['{Foe} burns out!', '{Foe} sinks into the magma!', 'The cavern goes dark: {foe} is down!'],
    item: ['{who} pulls *{item}* from the embers', '{who} claims *{item}*', 'The forge gives *{item}* to {who}'],
    daily: ['The cavern cools for the night. The day in the forge:', 'Embers glow in the dark. Today’s tally:', 'The lava slows. Today’s tally:'],
    seasonStart: ['The cavern mouth opens', 'The ground trembles: a new descent begins'],
    seasonEnd: ['The last ember fades', 'The eruption is over'],
    month: ['{Foe} wakes in the magma', '{Foe} rises from the lava', 'The ground shakes: {foe} is here'],
  },
});

export const themeIds = Object.freeze(Object.keys(STYLE));
