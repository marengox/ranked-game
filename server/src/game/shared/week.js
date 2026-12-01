// A board day is already a game-day date. Do calendar arithmetic in UTC without reinterpreting it as an event instant.
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function closeOf(day, board, onOrBefore) {
  const close = DAYS.indexOf(board?.weekClose?.day);
  const date = new Date(`${day}T00:00:00Z`);
  const forward = ((close < 0 ? 5 : close) - date.getUTCDay() + 7) % 7;
  date.setUTCDate(date.getUTCDate() + (onOrBefore && forward ? forward - 7 : forward));
  return date.toISOString().slice(0, 10);
}
export const weekOfDay = (day, board) => closeOf(day, board, false);
export const lastCloseOnOrBefore = (day, board) => closeOf(day, board, true);
