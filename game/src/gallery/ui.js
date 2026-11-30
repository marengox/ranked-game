// Small DOM helpers for the icon gallery.
import { toCanvas } from '../pixel/engine.js';

export const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return n;
};

export const isBaked = (b) => !!b && Number.isInteger(b.w) && Number.isInteger(b.h) && Array.isArray(b.col) && b.col.length === b.w * b.h;

// stage(baked, scale) -> <div class="stage"> with a crisp canvas
export const stage = (b, scale) => el('div', { class: 'stage', style: 'width:' + b.w * scale + 'px;height:' + b.h * scale + 'px' }, toCanvas(b, scale));

export const missing = (what) => el('div', { class: 'empty' }, 'missing art', el('br'), what);
