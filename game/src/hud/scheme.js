// The HUD's colour scheme (<html data-theme>) follows the sky: light in dawn and day, dark in dusk and night (src/game/sky.js).
// There is no toggle and no saved preference any more. ?scheme=dark|light (or ?theme=dark|light) still previews a scheme: the sky
// module turns it into night / day (previewSky), so this module only applies whatever scheme the sky says.
//   const scheme = initScheme();  scheme.set('dark' | 'light');  scheme.follow(sky);  scheme.get();  scheme.onChange(fn)
// index.html sets data-theme before the first paint from the same rule (the local hour, or the preview parameter).
const isScheme = (v) => v === 'dark' || v === 'light';

export function initScheme(root = document.documentElement) {
  const listeners = new Set();
  const get = () => (root.dataset.theme === 'light' ? 'light' : 'dark');
  const set = (next) => {
    if (!isScheme(next) || next === get()) return;
    root.dataset.theme = next;
    listeners.forEach((fn) => fn(next));
  };
  return {
    get,
    set,
    follow(sky) { set(sky?.scheme); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
