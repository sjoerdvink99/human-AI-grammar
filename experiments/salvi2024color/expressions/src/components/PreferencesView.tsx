import { useRef, useState } from 'react';
import { hexToLab, rgbToHex } from '../color/convert';
import { colormapAt } from '../color/colormap';
import { newId } from '../color/curve';
import type { Colormap, Curve, Preference } from '../types';
import { ColormapBar } from './ColormapBar';

interface Props {
  preferences: Preference[];
  prefCurve: Curve | null;
  prefColormap: Colormap | null;
  /** process 1 — human specify */
  onSpecify: (prefs: Preference[]) => void;
  /** process 2 — human modify */
  onModify: (prefs: Preference[]) => void;
}

/** Processes 1–2: sketch a colormap from preferred colours at positions. */
export function PreferencesView({ preferences, prefCurve, prefColormap, onSpecify, onModify }: Props) {
  const [newColor, setNewColor] = useState('#2a6fdb');
  const [active, setActive] = useState<string | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<string | null>(null);

  const posFromEvent = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };

  const add = (t: number) => {
    const hex = prefColormap ? rgbToHex(colormapAt(prefColormap, t)) : newColor;
    const pref: Preference = { id: newId('pref'), position: t, lab: hexToLab(hex), hex };
    setActive(pref.id);
    (preferences.length === 0 ? onSpecify : onModify)([...preferences, pref]);
  };
  const update = (id: string, patch: Partial<Preference>) =>
    onModify(preferences.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <section className="view">
      <h2>Sketch from preferences</h2>
      <p className="hint">
        Click the track to place a preferred colour at a position; drag a handle to move it; edit colours
        below. The colormap is interpolated through your preferences in CIELAB.
      </p>
      <div className="row">
        <label className="inline">
          Colour for first preference <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} />
        </label>
      </div>
      <div
        className="pref-track"
        ref={track}
        onPointerDown={(e) => {
          if (e.target === track.current) add(posFromEvent(e.clientX));
        }}
        onPointerMove={(e) => {
          if (drag.current) update(drag.current, { position: posFromEvent(e.clientX) });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
      >
        {preferences.map((p) => (
          <div
            key={p.id}
            className={'pref-handle' + (active === p.id ? ' active' : '')}
            style={{ left: `${p.position * 100}%`, background: p.hex }}
            title={`${p.hex} at ${p.position.toFixed(2)}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              drag.current = p.id;
              setActive(p.id);
              track.current?.setPointerCapture(e.pointerId);
            }}
          />
        ))}
      </div>
      {prefColormap ? (
        <>
          <ColormapBar colors={prefColormap.colors} clipped={prefColormap.clipped} height={56} />
          {prefCurve && (
            <div className="hint">
              Preference curve: {prefCurve.points.length} control points in CIELAB
              {prefColormap.clipped.some(Boolean) && ' · dark ticks mark out-of-gamut stretches'}
            </div>
          )}
        </>
      ) : (
        <div className="empty">No preferences yet — click the track above.</div>
      )}
      {preferences.length > 0 && (
        <table className="pref-table">
          <thead>
            <tr>
              <th>colour</th>
              <th>position</th>
              <th>L*, a*, b*</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {preferences.map((p) => (
              <tr key={p.id} className={active === p.id ? 'active' : ''} onClick={() => setActive(p.id)}>
                <td>
                  <input
                    type="color"
                    value={p.hex}
                    onChange={(e) => update(p.id, { hex: e.target.value, lab: hexToLab(e.target.value) })}
                  />
                </td>
                <td>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={p.position}
                    onChange={(e) => update(p.id, { position: +e.target.value })}
                  />{' '}
                  {p.position.toFixed(2)}
                </td>
                <td className="mono">{p.lab.map((v) => v.toFixed(1)).join(', ')}</td>
                <td>
                  <button onClick={() => onModify(preferences.filter((q) => q.id !== p.id))}>remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
