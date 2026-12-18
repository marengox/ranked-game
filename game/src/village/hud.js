import { uiIcon } from '../assets/icons/ui.js';

function label(target, names, me) {
  if (target.hint && !target.landing) return target.hint;
  if (target.enterable) return 'Enter ' + target.name;
  if (target.door) {
    const owner = target.id === me ? 'your' : (names.get(target.id) ?? target.id) + '’s';
    return 'Enter ' + owner + ' home';
  }
  if (target.landing) return 'Inspect ' + target.name;
  if (target.kind === 'stable') return 'Ride a horse';
  if (target.kind) return target.name;
  return 'Talk to ' + target.name;
}

export function mountHud(container, names, me, onExit, canChoose) {
  const root = document.createElement('div');
  root.className = 'village';
  root.innerHTML = `
    <canvas class="village-canvas" tabindex="-1" aria-label="Village. Walk with WASD, arrows or a click. Drag to orbit. Scroll to zoom. E to interact. M for the map, J for the journal."></canvas>
    <nav class="box village-bar" aria-label="Village">
      <button type="button" class="ib bar" data-back aria-label="Back" title="Back (Esc)">${uiIcon('back')}<span>BACK</span></button>
      <button type="button" class="ib bar" data-page="map" title="Map and travel (M)">${uiIcon('work')}<span>MAP</span></button>
      <button type="button" class="ib bar" data-page="journal" title="Journal and activities (J)">${uiIcon('guestbook')}<span>JOURNAL</span></button>
      <button type="button" class="ib bar" data-page="plots" title="Choose a plot for your Home" hidden>${uiIcon('home')}<span>PLOTS</span></button>
    </nav>
    <div class="box village-status" role="status" hidden></div>
    <div class="box village-toast" role="status" hidden></div>
    <div class="box village-prompt">
      <span data-walk>WASD to walk · Drag to orbit · E to interact · M for map</span>
      <button type="button" class="ib" data-enter hidden>${uiIcon('visit')}<span></span><kbd>E</kbd></button>
    </div>`;
  const canvas = root.querySelector('canvas');
  const status = root.querySelector('.village-status'), toast = root.querySelector('.village-toast');
  const walk = root.querySelector('[data-walk]'), enter = root.querySelector('[data-enter]');
  root.querySelector('[data-back]').addEventListener('click', onExit);
  root.querySelector('[data-page="plots"]').hidden = !canChoose;
  container.append(root);
  let previous, timer, dismiss;
  const prompt = root.querySelector('.village-prompt');

  function closePanel() {
    if (!dismiss) return false;
    dismiss();
    return true;
  }

  function openPanel({ title, kicker, content, onClose }) {
    closePanel();
    const panel = document.createElement('dialog');
    panel.className = 'box village-panel scroll';
    panel.setAttribute('aria-labelledby', 'village-title');
    panel.innerHTML = `
      <header>
        <div><small></small><h2 id="village-title"></h2></div>
        <button type="button" class="ib" aria-label="Close" title="Close (Esc)">Close</button>
      </header>`;
    panel.querySelector('small').textContent = kicker;
    panel.querySelector('h2').textContent = title;
    function close() {
      if (dismiss !== close) return;
      dismiss = null;
      panel.close();
      panel.remove();
      onClose?.();
      canvas.focus({ preventScroll: true });
    }
    panel.querySelector('button').addEventListener('click', close);
    panel.addEventListener('cancel', e => { e.preventDefault(); close(); });
    panel.addEventListener('click', e => {
      if (e.target !== panel) return;
      const r = panel.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    });
    dismiss = close;
    panel.append(content);
    root.append(panel);
    panel.showModal();
    return close;
  }

  return {
    root, canvas, enter, openPanel, closePanel,
    get busy() { return !!dismiss; },
    notify(text) {
      clearTimeout(timer);
      toast.textContent = text;
      toast.hidden = false;
      timer = setTimeout(() => { toast.hidden = true; }, 3600);
    },
    setStatus(text) {
      status.textContent = text ?? '';
      status.hidden = !text;
    },
    syncNames() { previous = undefined; },
    prompt(target, hidden) {
      if (prompt.hidden !== hidden) prompt.hidden = hidden;
      if (target === previous) return;
      previous = target;
      walk.hidden = !!target;
      enter.hidden = !target;
      if (target) enter.querySelector('span:not(.ui-ic)').textContent = label(target, names, me);
    },
    dispose() {
      clearTimeout(timer);
      closePanel();
      root.remove();
    },
  };
}
