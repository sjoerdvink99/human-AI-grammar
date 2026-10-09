import { useMemo, useRef, useState } from 'react';
import type { ColorOption, Colormap, Curve } from '../types';
import { colorOptions } from '../lib/adjust';
import { labToHex, clipToGamut } from '../lib/color';
import { sampleCurve } from '../lib/colormap';
import { Gradient } from './Gradient';

/**
 * Shows the working colormap with its control points.
 * P4: [human select] hover → color_position; [tool generate] → color_options; [human select] → chosen_color.
 */
export function WorkingColormap({ curve, colormap, busy, onChoose }: { curve: Curve; colormap: Colormap; busy: boolean; onChoose: (o: ColorOption, t: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // color_position_1 — updated only while the pointer is over the gradient, so moving down to the options keeps it
  const [position, setPosition] = useState<number | null>(null);
  const options = useMemo(() => (position === null ? [] : colorOptions(curve, position)), [curve, position]);
  const current = position === null ? null : labToHex(clipToGamut(sampleCurve(curve, position)));

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setPosition(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };

  return (
    <div className="working" onPointerLeave={() => setPosition(null)}>
      <div ref={ref} className="working-strip" onPointerMove={onMove}>
        <Gradient colormap={colormap} height={72} />
        {curve.points.map((p, i) => (
          <span key={i} className="cp-tick" style={{ left: `${p.t * 100}%` }} title={`control point ${i + 1}`} />
        ))}
        {position !== null && <span className="cursor" style={{ left: `${position * 100}%` }} />}
      </div>
      <div className="options-row">
        {position === null ? (
          <span className="hint">Hover over the colormap to see suggested hue and chroma adjustments for that point.</span>
        ) : (
          <div className="options" style={{ left: `clamp(0px, calc(${position * 100}% - 190px), calc(100% - 380px))` }}>
            <div className="opt current" title="current colour">
              <span style={{ background: current! }} />
              <small>{Math.round(position * 100)}% now</small>
            </div>
            {options.map((o) => (
              <button key={o.label} className="opt" disabled={busy} onClick={() => onChoose(o, position)} title={`apply ${o.label}`}>
                <span style={{ background: o.hex }} />
                <small>{o.label}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
