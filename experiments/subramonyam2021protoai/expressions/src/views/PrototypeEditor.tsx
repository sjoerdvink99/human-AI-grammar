// Direct-manipulation editor for prototype (artifact spatial): used for [human compose] (process 2)
// and [human modify] (process 3).
import { useEffect, useState } from 'react';
import type { ComponentKind, ProtoComponent, Prototype, Row } from '../types';
import { PrototypeView } from '../prototype';
import { uid } from '../state';

const DEFAULTS: Record<ComponentKind, Partial<ProtoComponent>> = {
  heading: { w: 280, h: 32, fontSize: 20, color: '#111827', background: 'transparent' },
  text: { w: 280, h: 48, fontSize: 14, color: '#374151', background: 'transparent' },
  badge: { w: 96, h: 24, fontSize: 12, color: '#ffffff', background: '#4f46e5' },
  bar: { w: 200, h: 8, fontSize: 12, color: '#111827', background: '#4f46e5' },
  button: { w: 136, h: 36, fontSize: 13, color: '#ffffff', background: '#111827' },
  box: { w: 280, h: 80, fontSize: 13, color: '#1f2937', background: '#f3f4f6' },
  list: { w: 280, h: 56, fontSize: 12, color: '#4f46e5', background: 'transparent' },
};

interface Props {
  prototype: Prototype;
  setPrototype: (p: Prototype) => void;
  row?: Row;
  fields: string[];
  outputFields: string[];
}

export function PrototypeEditor({ prototype, setPrototype, row, fields, outputFields }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = prototype.components.find((c) => c.id === selectedId) ?? null;

  const update = (c: ProtoComponent) => setPrototype({ ...prototype, components: prototype.components.map((x) => (x.id === c.id ? c : x)) });
  const remove = (id: string) => {
    setPrototype({ ...prototype, components: prototype.components.filter((x) => x.id !== id) });
    setSelectedId(null);
  };
  const add = (kind: ComponentKind) => {
    const d = DEFAULTS[kind];
    const y = Math.min(prototype.height - (d.h ?? 30), 16 + prototype.components.reduce((m, c) => Math.max(m, c.y + c.h), 0));
    const field = kind === 'bar' ? outputFields.find((f) => /confidence|score/.test(f)) : outputFields[0];
    const c: ProtoComponent = {
      id: uid(), kind, x: 20, y: Math.max(0, y), w: d.w!, h: d.h!, fontSize: d.fontSize!, color: d.color!, background: d.background!,
      binding: kind === 'button' ? { type: 'static', text: 'Action' } : field ? { type: 'field', field } : { type: 'static', text: 'Text' },
      hideWhenEmpty: false,
    };
    setPrototype({ ...prototype, components: [...prototype.components, c] });
    setSelectedId(c.id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected || (e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') remove(selected.id);
      const step = e.shiftKey ? 16 : 4;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[e.key]) {
        e.preventDefault();
        update({ ...selected, x: Math.max(0, selected.x + moves[e.key][0]), y: Math.max(0, selected.y + moves[e.key][1]) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="editor">
      <div className="palette">
        <div className="label">Add component</div>
        {(Object.keys(DEFAULTS) as ComponentKind[]).map((k) => (
          <button key={k} onClick={() => add(k)}>+ {k}</button>
        ))}
        <div className="label">Frame</div>
        <label className="small">W <input type="number" value={prototype.width} onChange={(e) => setPrototype({ ...prototype, width: Math.max(120, Number(e.target.value)) })} /></label>
        <label className="small">H <input type="number" value={prototype.height} onChange={(e) => setPrototype({ ...prototype, height: Math.max(120, Number(e.target.value)) })} /></label>
      </div>
      <div className="canvas-area">
        <PrototypeView prototype={prototype} row={row} editing={{ selectedId, onSelect: setSelectedId, onChange: update }} />
        {!prototype.components.length && <p className="muted center">Add components on the left, then drag them into place. Bind each to a data field.</p>}
      </div>
      <div className="inspector">
        {selected ? (
          <>
            <div className="label">{selected.kind}</div>
            <label>Content
              <select value={selected.binding.type === 'field' ? 'field:' + selected.binding.field : 'static'}
                onChange={(e) => update({ ...selected, binding: e.target.value === 'static' ? { type: 'static', text: selected.binding.type === 'static' ? selected.binding.text : 'Text' } : { type: 'field', field: e.target.value.slice(6) } })}>
                <option value="static">Static text</option>
                <optgroup label="Model outputs">{outputFields.map((f) => <option key={f} value={'field:' + f}>{'{' + f + '}'}</option>)}</optgroup>
                <optgroup label="Persona fields">{fields.filter((f) => !outputFields.includes(f)).map((f) => <option key={f} value={'field:' + f}>{'{' + f + '}'}</option>)}</optgroup>
              </select>
            </label>
            {selected.binding.type === 'static' && (
              <label>Text <input value={selected.binding.text} onChange={(e) => update({ ...selected, binding: { type: 'static', text: e.target.value } })} /></label>
            )}
            <label>Kind
              <select value={selected.kind} onChange={(e) => update({ ...selected, kind: e.target.value as ComponentKind })}>
                {(Object.keys(DEFAULTS) as ComponentKind[]).map((k) => <option key={k}>{k}</option>)}
              </select>
            </label>
            <div className="two">
              <label>Font <input type="number" value={selected.fontSize} onChange={(e) => update({ ...selected, fontSize: Math.max(8, Number(e.target.value)) })} /></label>
              <label>Text <input type="color" value={selected.color} onChange={(e) => update({ ...selected, color: e.target.value })} /></label>
              <label>Fill <input type="color" value={selected.background === 'transparent' ? '#ffffff' : selected.background} onChange={(e) => update({ ...selected, background: e.target.value })} /></label>
              <label className="check"><input type="checkbox" checked={selected.background === 'transparent'} onChange={(e) => update({ ...selected, background: e.target.checked ? 'transparent' : '#f3f4f6' })} /> no fill</label>
            </div>
            <div className="two">
              {(['x', 'y', 'w', 'h'] as const).map((k) => (
                <label key={k}>{k.toUpperCase()} <input type="number" value={selected[k]} onChange={(e) => update({ ...selected, [k]: Number(e.target.value) })} /></label>
              ))}
            </div>
            <label className="check"><input type="checkbox" checked={selected.hideWhenEmpty} onChange={(e) => update({ ...selected, hideWhenEmpty: e.target.checked })} /> Hide when value is empty</label>
            <button className="danger" onClick={() => remove(selected.id)}>Delete component</button>
          </>
        ) : (
          <p className="muted">Select a component to edit its binding and style. Drag to move, drag the corner to resize, arrow keys nudge.</p>
        )}
      </div>
    </div>
  );
}
