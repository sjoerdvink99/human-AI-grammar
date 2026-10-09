import type { Colormap, Curve } from '../types';
import { ColormapBar } from './ColormapBar';

interface Props {
  candidateCurves: Curve[];
  candidateColormaps: Colormap[];
  selectedId: string | null;
  busy: boolean;
  onGenerate: () => void;
  onRegenerate: () => void;
  /** process 3 — human select */
  onSelect: (index: number) => void;
}

/** Process 3: generate candidate colormaps from the settings and pick one. */
export function GenerateView({ candidateCurves, candidateColormaps, selectedId, busy, onGenerate, onRegenerate, onSelect }: Props) {
  return (
    <section className="view">
      <h2>Generate candidates</h2>
      <p className="hint">Candidates are generated from the settings only. Pick one to refine it.</p>
      <div className="row">
        <button className="primary" onClick={onGenerate} disabled={busy}>
          {busy ? 'Generating…' : 'Generate candidates'}
        </button>
        {candidateCurves.length > 0 && (
          <button onClick={onRegenerate} disabled={busy}>
            Regenerate (new seed)
          </button>
        )}
      </div>
      <div className="gallery">
        {candidateColormaps.map((cm, i) => (
          <button
            key={cm.curveId}
            className={'candidate' + (selectedId === cm.curveId ? ' selected' : '')}
            onClick={() => onSelect(i)}
          >
            <ColormapBar colors={cm.colors} clipped={cm.clipped} height={44} />
            <span>
              Candidate {i + 1} · {candidateCurves[i].points.length} control points
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
