// Block Kit → HTML, close enough to Slack to judge wording and layout by eye (the preview script). Not for anything else.
const inline = (mrkdwn) => String(mrkdwn)
  .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
  .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,:;!?])/g, '$1<i>$2</i>')
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\n/g, '<br>');
// text in Slack mrkdwn is already escaped (&amp; &lt; &gt;), so it is HTML-safe as it is; anything else is escaped here.
const safe = (s) => String(s).replace(/&(?!(amp|lt|gt);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renderBlocks(blocks = []) {
  return blocks.map((b) => {
    if (b.type === 'header') return `<div class="header">${safe(b.text.text)}</div>`;
    if (b.type === 'section') return `<div class="section">${inline(safe(b.text.text))}</div>`;
    if (b.type === 'context') return `<div class="context">${b.elements.map((e) => inline(safe(e.text))).join(' &nbsp;·&nbsp; ')}</div>`;
    if (b.type === 'divider') return '<hr>';
    return '';
  }).join('');
}

// name: the app's name as the bot shows it in Slack (branding.productName).
export function renderPage(groups, title = 'Ranked: Slack feed preview', { name = 'Ranked' } = {}) {
  const css = `body{font:15px/1.46 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;background:#f4f4f4;margin:0;padding:24px;color:#1d1c1d}
  h1{font-size:20px}h2{margin:32px 0 8px;font-size:16px;text-transform:uppercase;letter-spacing:.05em;color:#555}
  .msg{display:flex;gap:10px;background:#fff;border-radius:8px;padding:10px 14px;margin:8px 0;max-width:760px;box-shadow:0 1px 2px #0002}
  .avatar{flex:none;width:36px;height:36px;border-radius:6px;background:#4a154b;color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px}
  .name{font-weight:700}.name small{font-weight:400;color:#777;margin-left:6px}.kind{color:#888;font-size:12px}
  .header{font-size:18px;font-weight:700;margin:4px 0}.section{margin:3px 0}.context{font-size:12px;color:#616061;margin:4px 0}
  code{background:#f0f0f0;border:1px solid #ddd;border-radius:3px;padding:0 3px;font-size:90%;color:#c0392b}`;
  const body = groups.map(({ title: heading, messages }) => `<h2>${safe(heading)}</h2>${messages.map((m) => `<div class="msg"><div class="avatar">🏆</div><div><div class="name">${safe(name)} <small>APP</small> <span class="kind">${safe(m.label)}</span></div>${renderBlocks(m.blocks)}</div></div>`).join('')}`).join('');
  return `<!doctype html><meta charset="utf-8"><title>${safe(title)}</title><style>${css}</style><h1>${safe(title)}</h1>${body}`;
}
