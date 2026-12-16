// Undo / redo for edit mode: a stack of home snapshots (homes are small plain data). Pure. OWNER: home-edit.
//   const h = createHistory(home) -> { current, push(home) -> bool, undo(), redo(), canUndo, canRedo, dirty, markSaved(home?, reconcile?), reset(home), steps }
// push() ignores a home equal to the current one; a push after an undo drops the redo branch. markSaved() remembers the saved
// snapshot, dirty compares the current one to it (so undoing back to the saved state is clean again).
const key = (home) => JSON.stringify(home);

export function createHistory(initial, { limit = 100 } = {}) {
  let stack = [initial], at = 0, saved = key(initial);
  return {
    get current() { return stack[at]; },
    get canUndo() { return at > 0; },
    get canRedo() { return at < stack.length - 1; },
    get dirty() { return key(stack[at]) !== saved; },
    get steps() { return at; },
    push(home) {
      if (key(home) === key(stack[at])) return false;
      stack = stack.slice(0, at + 1);
      stack.push(home);
      if (stack.length > limit) stack = stack.slice(stack.length - limit);
      at = stack.length - 1;
      return true;
    },
    undo() { if (at > 0) at--; return stack[at]; },
    redo() { if (at < stack.length - 1) at++; return stack[at]; },
    // A reply can acknowledge a snapshot other than the one we're on (even a dropped branch).
    // Apply server additions across undo and redo without making a new editing step.
    markSaved(home = stack[at], reconcile) {
      if (reconcile) stack = stack.map(reconcile);
      saved = key(home);
    },
    reset(home) { stack = [home]; at = 0; saved = key(home); },
  };
}
