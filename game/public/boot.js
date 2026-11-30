// Runs before first paint (a classic script in <head>, kept out of index.html so the server's Content-Security-Policy needs no
// inline scripts). Errors for the layout check (scripts/check.sh), and the colour scheme before first paint (see src/hud/scheme.js, src/game/sky.js).
window.__errors = [];
addEventListener('error', (e) => { if (e instanceof ErrorEvent) window.__errors.push(String(e.message) + (e.filename ? ' @' + e.filename.split('/').pop() + ':' + e.lineno : '')); });
addEventListener('unhandledrejection', (e) => window.__errors.push('rejected: ' + String(e.reason && e.reason.message || e.reason)));
(function () {
  // The scheme follows the sky (src/game/sky.js): light from dawn to dusk, dark at night; ?scheme= / ?sky= preview one. The module corrects
  // this once the sky is known (the viewer's place); here it is only the local hour, so the first paint is right nearly always.
  var q = new URLSearchParams(location.search), h = new Date().getHours() + new Date().getMinutes() / 60;
  var phase = q.get('sky'), forced = [q.get('scheme'), q.get('theme')].filter(function (v) { return v === 'dark' || v === 'light'; })[0];
  document.documentElement.dataset.theme = ['dawn', 'day'].indexOf(phase) >= 0 ? 'light' : ['dusk', 'night'].indexOf(phase) >= 0 ? 'dark' : forced || (h >= 5.6 && h < 17.6 ? 'light' : 'dark');
  var art = q.get('theme'); if (['haunted', 'glacier', 'meadow', 'volcano'].indexOf(art) >= 0) document.documentElement.dataset.art = art;
})();
