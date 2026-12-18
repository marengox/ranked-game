import { playerRoute } from '../home/route.js';

const ADMISSION_MS = 10_000;

// load(route, signal) prepares without touching the visible world. It returns a synchronous
// mount({back, door}) so only one WebGL scene owns the canvas, even across lazy imports.
// Optional mount.admit() uses that same signal and runs only after canLeave(signal)
// approves. Reject to keep the old scene. Abort releases uncommitted preparation;
// after a successful mount the new scene owns cleanup via dispose().
export function createNavigation({ players, leaveStage, returnToStage, load, onError = console.warn, browser = window }) {
  const { document, history, location } = browser;
  let scene = null, tools = null, pending = null, opener = null;
  let step = -1, baseStep = 0, baseHash = '', traveling = false;

  // Number same-document entries so a veto can undo browser Back without overwriting
  // the prior destination. A direct link has no in-game predecessor: replace it locally.
  function replace(hash) {
    history.replaceState({ ...history.state, rankedStep: step }, '', location.pathname + location.search + hash);
  }

  function go(to, fallback) {
    if (traveling) return;
    pending?.controller.abort(); // history.go is asynchronous; stop a pending mount now
    if (to === step) {
      replace(fallback);
      return sync();
    }
    traveling = true;
    history.go(to - step);
  }

  function closeTools() {
    const old = tools;
    tools = null;
    old?.handle.close();
  }

  function restoreStage() {
    returnToStage();
    // A standings refresh can replace the original link while the stage is hidden.
    const focus = opener.element?.isConnected && opener.element !== document.body ? opener.element
      : document.querySelector?.(`a[href="${opener.href}"]`) ?? document.querySelector?.('a[href="#village"]');
    opener = null;
    if (!tools) focus?.focus({ preventScroll: true });
  }

  function failedMount(error, route) {
    if (!tools && location.hash === baseHash) replace('');
    baseHash = '';
    baseStep = step;
    restoreStage();
    onError(error, route);
  }

  async function transition(request) {
    const { hash, controller } = request, { signal } = controller;
    const route = playerRoute(hash, players()), work = route?.kind === 'work';
    const stale = () => signal.aborted || location.hash !== hash;
    // A loader or leave prompt may ignore abort. Never make the caller wait for it.
    let cancel, deadline, committed = false;
    const cancelled = new Promise((resolve) => { cancel = resolve; });
    signal.addEventListener('abort', cancel);
    try {
      if (!work) closeTools();
      if (work && tools) {
        const { handle } = tools;
        if ((handle.player ?? tools.route.id) === route.id && tools.route.tab === route.tab) return;
        tools.route = route;
        handle.setPlayer(route.id);
        handle.setTab(route.tab ?? 'history');
        return;
      }
      if (!work && route?.kind === scene?.route.kind && route?.id === scene?.route.id) {
        baseStep = step; baseHash = hash;
        return;
      }

      const mount = route && await Promise.race([load(route, signal), cancelled]);
      if (stale()) return;
      if (work) {
        const handle = mount({ back() {
          if (tools?.handle !== handle) return; // already closed by a browser navigation
          tools = null;
          go(baseStep, baseHash);
        } });
        tools = { handle, route };
        committed = true;
        return;
      }

      if (scene?.handle.canLeave) {
        const allowed = await Promise.race([scene.handle.canLeave(signal), cancelled]);
        if (stale()) return;
        if (!allowed) return go(baseStep, baseHash);
      }

      // Joining can replace a live lease. Only bound this step, not the user's decision.
      if (mount?.admit) {
        const timeout = new Promise((_, reject) => {
          deadline = setTimeout(() => reject(new Error('Room admission timed out')), ADMISSION_MS);
        });
        await Promise.race([mount.admit(), cancelled, timeout]);
        if (stale()) return;
      }

      function commit() {
        if (stale()) return;
        if (scene) {
          scene.handle.dispose();
          scene = null;
        } else {
          opener = { element: document.activeElement, href: route.kind === 'home' ? '#home/' + route.id : '#village' };
          leaveStage();
        }
        baseStep = step; baseHash = hash;
        if (!route) {
          restoreStage();
          committed = true;
          return;
        }

        const next = { route };
        try {
          next.handle = mount({
            back() {
              if (scene !== next || tools) return;
              if (pending) go(baseStep, baseHash);
              else go(Math.max(0, baseStep - 1), '');
            },
            door() {
              if (scene !== next || tools || pending || traveling) return;
              if (route.kind === 'home') location.hash = '#village/' + route.id;
              else if (route.kind === 'hall') location.hash = '#village';
            },
          });
        } catch (error) {
          return failedMount(error, route);
        }
        committed = true;
        scene = next;
        return next.handle.ready?.catch((error) => {
          if (scene !== next) return;
          scene = null;
          next.handle.dispose();
          failedMount(error, route);
        });
      }

      // Snapshot the still-live doorway only after admission. Mount with a
      // single WebGL context and reveal the next canvas after its first draw.
      const passage = scene && route && scene.route.kind !== route.kind;
      if (passage && document.startViewTransition && !browser.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        const transition = document.startViewTransition(commit);
        transition.ready.catch(() => {}); // A skipped animation still runs commit.
        await transition.updateCallbackDone;
      } else commit();
    } catch (error) {
      if (stale()) return;
      go(baseStep, baseHash);
      onError(error, route);
    } finally {
      clearTimeout(deadline);
      signal.removeEventListener('abort', cancel);
      if (!committed) controller.abort();
      if (pending === request) pending = null;
    }
  }

  function sync() {
    const { hash } = location;
    if (pending?.hash === hash && !pending.controller.signal.aborted) return pending.done;
    pending?.controller.abort();
    traveling = false;
    step = step < 0 ? 0 : history.state?.rankedStep ?? step + 1;
    if (history.state?.rankedStep !== step) replace(hash);
    const request = { hash, controller: new AbortController() };
    pending = request;
    request.done = transition(request);
    return request.done;
  }

  return {
    start() { browser.addEventListener('hashchange', sync); return sync(); },
    dispose() {
      browser.removeEventListener('hashchange', sync);
      pending?.controller.abort();
      pending = null;
      closeTools();
      scene?.handle.dispose();
      scene = null;
    },
  };
}
