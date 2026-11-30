import { esc } from './dom.js';

const number = (value) => Math.max(0, Math.min(999, Math.floor(Number(value) || 0)));
export function activityHTML(activity, connection = 'connecting') {
  const unknown = !activity || connection === 'unavailable';
  const counts = activity?.counts ?? {};
  const summary = ['detected', 'judging', 'delayed'].filter((key) => number(counts[key])).map((key) => `${number(counts[key])} ${key}`).join(' · ');
  const items = (Array.isArray(activity?.items) ? activity.items : []).filter((item) => ['detected', 'judging', 'delayed'].includes(item.state)).slice(0, 5);
  const heading = unknown ? 'Updates unavailable' : summary || 'No work processing';
  const detail = unknown ? 'Processing status unknown. Retrying automatically; the last board is still shown.' : summary ? 'Work detected; LP appears only after scoring.' : 'No detected work awaiting scoring. Source outages may delay detection.';
  return `<div class="live-heading">${esc(heading)}</div><p>${esc(detail)}</p>${items.length ? `<ul>${items.map((item) => `<li><span class="live-state">${esc(item.state)}</span> ${esc(String(item.title ?? item.kind ?? 'Work').slice(0, 180))}${item.player ? ` <span class="live-player">· ${esc(String(item.player).slice(0, 40))}</span>` : ''}${item.reason ? `<small>${esc(String(item.reason).slice(0, 180))}</small>` : ''}</li>`).join('')}</ul>` : ''}`;
}

export function createActivityStatus(host = document.body) {
  const root = document.createElement('aside');
  root.className = 'box h-live';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.setAttribute('aria-atomic', 'true');
  root.setAttribute('aria-label', 'Work processing status');
  let activity = null, connection = 'connecting', last = '';
  function render() {
    const html = activityHTML(activity, connection);
    if (html !== last) { root.innerHTML = html; last = html; }
  }
  host.append(root); render();
  return {
    update(next) { activity = next; render(); },
    connection(next) { connection = next; render(); },
    destroy() { root.remove(); },
  };
}
