// Small DOM helpers and the shared camera panel (view + camera record + version history).
import type { AppContext } from './context';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) e.append(c);
  return e;
}

export function section(title: string, ...children: (Node | string)[]) {
  return el('section', { class: 'card' }, el('h3', {}, title), ...children);
}

export function slider(label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void, onChange?: (v: number) => void, unit = '') {
  const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  const out = el('span', { class: 'val' }, `${value}${unit}`);
  input.addEventListener('input', () => {
    out.textContent = `${input.value}${unit}`;
    onInput(Number(input.value));
  });
  if (onChange) input.addEventListener('change', () => onChange(Number(input.value)));
  const row = el('label', { class: 'slider' }, el('span', { class: 'lbl' }, label), input, out);
  return {
    row,
    input,
    set(v: number) {
      input.value = String(v);
      out.textContent = `${input.value}${unit}`;
    },
  };
}

export function button(label: string, onClick: () => void, cls = '') {
  const b = el('button', { class: cls }, label);
  b.addEventListener('click', onClick);
  return b;
}

export function select<T extends string>(label: string, options: [T, string][], value: T, onChange: (v: T) => void) {
  const s = el('select');
  for (const [v, t] of options) s.append(el('option', { value: v }, t));
  s.value = value;
  s.addEventListener('change', () => onChange(s.value as T));
  return { row: el('label', { class: 'field' }, el('span', { class: 'lbl' }, label), s), input: s };
}

export function checkbox(label: string, value: boolean, onChange: (v: boolean) => void) {
  const c = el('input', { type: 'checkbox' });
  c.checked = value;
  c.addEventListener('change', () => onChange(c.checked));
  return { row: el('label', { class: 'check' }, c, label), input: c };
}

/** Horizontal bars for numeric collections (microphone_levels*, heat_values*). */
export class Bars {
  el = el('div', { class: 'bars' });
  private rows = new Map<string, { fill: HTMLElement; val: HTMLElement; row: HTMLElement }>();
  update(items: { id: string; label: string; value: number; max: number; color: string; highlight?: boolean }[], marker?: number) {
    for (const it of items) {
      let r = this.rows.get(it.id);
      if (!r) {
        const fill = el('div', { class: 'fill' });
        const val = el('span', { class: 'bval' });
        const track = el('div', { class: 'track' }, fill);
        if (marker !== undefined) track.append(el('div', { class: 'marker' }));
        const row = el('div', { class: 'bar' }, el('span', { class: 'blabel' }, it.label), track, val);
        this.el.append(row);
        r = { fill, val, row };
        this.rows.set(it.id, r);
      }
      r.fill.style.width = `${Math.min(100, (it.value / it.max) * 100)}%`;
      r.fill.style.background = it.color;
      r.val.textContent = it.value.toFixed(2);
      r.row.classList.toggle('hl', !!it.highlight);
      const m = r.row.querySelector('.marker') as HTMLElement | null;
      if (m && marker !== undefined) m.style.left = `${(marker / it.max) * 100}%`;
    }
  }
}

export const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** The camera view (view_1..view_6) plus the camera record and its versions. Created once, reused by modes. */
export class CameraPanel {
  el: HTMLElement;
  canvas = el('canvas', { class: 'view16x9' });
  private readout = el('div', { class: 'mono small' });
  private history = el('ol', { class: 'history' });
  label = el('span', { class: 'viewlabel' }, 'view');
  overlay = el('div', { class: 'viewoverlay' });

  constructor(private ctx: AppContext) {
    const wrap = el('div', { class: 'viewwrap' }, this.canvas, this.label, this.overlay);
    this.el = el(
      'div',
      { class: 'camerapanel' },
      section('Camera view', wrap, this.readout),
      section('Camera versions', el('p', { class: 'muted small' }, 'Every committed change is kept; click a version to revert to it.'), this.history),
    );
    ctx.camera.onChange(() => this.renderHistory());
    this.renderHistory();
  }

  private renderHistory() {
    this.history.replaceChildren(
      ...[...this.ctx.camera.history].reverse().slice(0, 14).map((h, i) => {
        const li = el('li', { class: i === 0 ? 'current' : '' }, el('b', {}, `camera_${h.version}`), ` · ${h.process} · ${new Date(h.time).toLocaleTimeString()}`);
        li.title = this.ctx.describe(h.record);
        li.addEventListener('click', () => this.ctx.camera.revert(h.version));
        return li;
      }),
    );
  }

  render() {
    this.ctx.renderer.render(this.ctx.sim.scene, this.ctx.liveCam, this.canvas);
    this.readout.textContent = this.ctx.describe(this.ctx.camera.live);
  }
}
