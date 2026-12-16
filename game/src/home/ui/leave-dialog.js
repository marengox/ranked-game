// Native modal focus containment and Escape. This is a decision, not a save:
// close the prompt before submitting so edit mode remains usable during the reply.
export function askHomeLeave(container, { signal, saving, conflict }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'hm-win hm-leave';
    dialog.setAttribute('aria-labelledby', 'hm-leave-title');
    dialog.setAttribute('aria-describedby', 'hm-leave-description');
    const note = saving ? 'An earlier save is in progress. Discard only drops later edits.'
      : conflict ? 'Stay to review the competing changes before saving.' : 'Save to share your changes with visitors.';
    dialog.innerHTML = `<header><h2 id="hm-leave-title">Leave home?</h2></header>
      <p id="hm-leave-description">${note} Keep Draft keeps your edits private in this tab until you return. Closing the tab may erase them.</p>
      <footer>
        <button type="button" class="hm-btn primary" data-choice="save" ${conflict ? 'disabled' : ''}>Save</button>
        <button type="button" class="hm-btn" data-choice="keep">Keep Draft</button>
        <button type="button" class="hm-btn danger" data-choice="discard">Discard</button>
        <button type="button" class="hm-btn" data-choice="stay" autofocus>Stay</button>
      </footer>`;
    const finish = (choice) => {
      signal.removeEventListener('abort', stay);
      dialog.close();
      dialog.remove();
      resolve(choice);
    };
    const stay = () => finish('stay');
    dialog.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-choice]');
      if (button && !button.disabled) finish(button.dataset.choice);
    });
    dialog.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
    });
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); stay(); });
    signal.addEventListener('abort', stay, { once: true });
    container.appendChild(dialog);
    dialog.showModal();
  });
}
