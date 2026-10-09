import type { Colormap, ColorOption, Curve, Preference } from '../types';
import { ColormapBar } from './ColormapBar';
import { CurveEditor } from './CurveEditor';

interface Props {
  selectedCurve: Curve;
  selectedColormap: Colormap;
  preferences: Preference[];
  colorPosition: number | null;
  colorOptions: ColorOption[];
  chosenColor: ColorOption | null;
  /** process 4 — human select (position on the colormap) */
  onSelectPosition: (t: number) => void;
  /** process 4 — human select (one of the colour options) */
  onChooseColor: (opt: ColorOption) => void;
  /** process 5 — human modify (curve) */
  onModifyCurve: (curve: Curve, movedIndex: number | null) => void;
}

/** Processes 4–5: refine the selected colormap by pinning colours or editing the curve. */
export function RefineView(p: Props) {
  const pins = p.preferences.filter((q) => q.pinned);
  return (
    <section className="view">
      <h2>Refine</h2>
      <h3>Pin a colour</h3>
      <p className="hint">Click a position on the colormap, then choose one of the suggested colours there.</p>
      <ColormapBar
        colors={p.selectedColormap.colors}
        clipped={p.selectedColormap.clipped}
        height={56}
        onPick={p.onSelectPosition}
        markers={[
          ...pins.map((q) => ({ t: q.position, color: q.hex, title: `pin ${q.hex}` })),
          ...(p.colorPosition !== null ? [{ t: p.colorPosition, active: true, title: 'selected position' }] : []),
        ]}
      />
      {p.colorPosition !== null && (
        <div className="options">
          <div className="hint">Options at t = {p.colorPosition.toFixed(2)}</div>
          <div className="swatches">
            {p.colorOptions.map((o) => (
              <button
                key={o.id}
                className={'swatch' + (p.chosenColor?.id === o.id ? ' chosen' : '')}
                style={{ background: o.hex }}
                title={`${o.label} ${o.hex}`}
                onClick={() => p.onChooseColor(o)}
              />
            ))}
          </div>
        </div>
      )}
      {pins.length > 0 && (
        <div className="pins">
          Pinned colours:{' '}
          {pins.map((q) => (
            <span key={q.id} className="pin-chip">
              <i style={{ background: q.hex }} /> {q.position.toFixed(2)}
            </span>
          ))}
        </div>
      )}
      <h3>Edit the curve</h3>
      <CurveEditor curve={p.selectedCurve} preferences={p.preferences} onModify={p.onModifyCurve} />
    </section>
  );
}
