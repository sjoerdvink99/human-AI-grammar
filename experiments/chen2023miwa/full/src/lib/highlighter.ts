// tool_1 translate: render highlighted_view — overlay boxes drawn inside the target page.
export type HighlightKind = 'entity' | 'debug' | 'hover' | 'flash';

const COLORS: Record<HighlightKind, string> = {
  entity: 'rgba(245, 158, 11, 0.9)',
  debug: 'rgba(37, 99, 235, 0.95)',
  hover: 'rgba(16, 185, 129, 0.9)',
  flash: 'rgba(220, 38, 38, 0.9)',
};

export function clearHighlight(doc: Document | null | undefined, kind: HighlightKind): void {
  doc?.getElementById(`__sx_${kind}`)?.remove();
}

export function highlight(doc: Document | null | undefined, els: Element[], kind: HighlightKind, opts: { scroll?: boolean; label?: (i: number) => string } = {}): void {
  if (!doc?.body) return;
  clearHighlight(doc, kind);
  const layer = doc.createElement('div');
  layer.id = `__sx_${kind}`;
  layer.setAttribute('style', 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483646;');
  const win = doc.defaultView!;
  els.forEach((el, i) => {
    const r = el.getBoundingClientRect();
    const box = doc.createElement('div');
    const color = COLORS[kind];
    box.setAttribute(
      'style',
      `position:absolute;left:${r.left + win.scrollX - 2}px;top:${r.top + win.scrollY - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;` +
        `outline:2px ${kind === 'hover' ? 'dashed' : 'solid'} ${color};background:${color.replace(/[\d.]+\)$/, '0.12)')};border-radius:3px;`,
    );
    const text = opts.label?.(i);
    if (text) {
      const tag = doc.createElement('span');
      tag.textContent = text;
      tag.setAttribute('style', `position:absolute;left:-2px;top:-18px;font:11px/16px system-ui,sans-serif;background:${color};color:#fff;padding:0 4px;border-radius:3px;white-space:nowrap;`);
      box.appendChild(tag);
    }
    layer.appendChild(box);
  });
  doc.body.appendChild(layer);
  if (opts.scroll && els[0]) els[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function flash(doc: Document | null | undefined, el: Element): void {
  highlight(doc, [el], 'flash');
  setTimeout(() => clearHighlight(doc, 'flash'), 600);
}
