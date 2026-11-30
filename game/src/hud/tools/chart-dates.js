// The Friday close of a day's week ('YYYY-MM-DD'), for the tools (the WEEKS chart picks a day; WORK opens its week).
const DAY_MS = 86_400_000;
export const weekOfDay = (day) => { const ms = Date.parse(`${day}T00:00:00Z`); return new Date(ms + ((5 - new Date(ms).getUTCDay() + 7) % 7) * DAY_MS).toISOString().slice(0, 10); };
