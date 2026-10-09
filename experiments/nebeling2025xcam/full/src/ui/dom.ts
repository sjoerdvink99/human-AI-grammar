// Tiny DOM helpers.
type Attrs = Record<string, unknown>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Labeled range slider bound to getter/setter; returns [element, refresh]. */
export function slider(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt = (v: number) => v.toFixed(2)): [HTMLElement, () => void] {
  const out = h('output');
  const input = h('input', { type: 'range', min, max, step });
  input.addEventListener('input', () => {
    set(Number(input.value));
    out.textContent = fmt(Number(input.value));
  });
  const refresh = () => {
    if (document.activeElement !== input) input.value = String(get());
    out.textContent = fmt(get());
  };
  refresh();
  return [h('label', { class: 'row slider' }, h('span', {}, label), input, out), refresh];
}

export function checkbox(label: string, get: () => boolean, set: (v: boolean) => void): [HTMLElement, () => void] {
  const input = h('input', { type: 'checkbox' });
  input.addEventListener('change', () => set(input.checked));
  const refresh = () => (input.checked = get());
  refresh();
  return [h('label', { class: 'check' }, input, label), refresh];
}

export function select<T extends string>(label: string, options: [T, string][] | (() => [T, string][]), get: () => T, set: (v: T) => void): [HTMLElement, () => void] {
  const sel = h('select');
  let last = '';
  const build = () => {
    const opts = typeof options === 'function' ? options() : options;
    const sig = JSON.stringify(opts);
    if (sig !== last) {
      last = sig;
      sel.replaceChildren(...opts.map(([v, t]) => h('option', { value: v }, t)));
    }
  };
  sel.addEventListener('change', () => set(sel.value as T));
  const refresh = () => {
    build();
    if (document.activeElement !== sel) sel.value = get();
  };
  refresh();
  return [h('label', { class: 'row' }, h('span', {}, label), sel), refresh];
}

export function section(title: string, process: number | number[], ...children: Child[]) {
  const ps = Array.isArray(process) ? process : [process];
  return h('section', { class: 'card' }, h('h3', {}, title, ...ps.map((p) => h('span', { class: 'pbadge', title: `design process ${p}` }, `P${p}`))), ...children);
}

/** Horizontal bar for numeric values (microphone levels, heat). */
export function bar(label: string, value: number, max: number, opts: { threshold?: number; active?: boolean; color?: string } = {}) {
  const pct = Math.max(0, Math.min(1, value / max)) * 100;
  return h(
    'div',
    { class: `bar ${opts.active ? 'active' : ''}` },
    h('span', { class: 'bar-label' }, label),
    h(
      'div',
      { class: 'bar-track' },
      h('div', { class: 'bar-fill', style: { width: `${pct}%`, background: opts.color ?? '' } }),
      opts.threshold !== undefined ? h('div', { class: 'bar-threshold', style: { left: `${(opts.threshold / max) * 100}%` } }) : null,
    ),
    h('span', { class: 'bar-value' }, value.toFixed(2)),
  );
}
