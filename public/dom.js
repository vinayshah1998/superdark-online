// h('button.primary', { onclick }, 'Text', child) builds an element. Text is never parsed as HTML.
export function h(spec, props, ...kids) {
  if (props === null || typeof props !== 'object' || props.nodeType || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

// Swap a region's content, keeping keyboard focus and scroll on elements with the same data-key.
export function swap(region, ...content) {
  const key = document.activeElement?.closest?.('[data-key]')?.dataset.key;
  const scroll = new Map([...region.querySelectorAll('[data-scroll]')].map((e) => [e.dataset.scroll, e.scrollTop]));
  region.replaceChildren(...content.flat(Infinity).filter(Boolean));
  for (const e of region.querySelectorAll('[data-scroll]')) if (scroll.has(e.dataset.scroll)) e.scrollTop = scroll.get(e.dataset.scroll);
  if (key && !document.activeElement?.closest?.('[data-key]')) region.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
