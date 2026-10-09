import type { Colormap, Curve } from '../types';
import { Gradient } from './Gradient';
import { FieldCanvas } from './FieldCanvas';
import { builtinFields } from '../lib/fields';

export interface Candidate {
  id: string;
  curve: Curve; // candidate_curves_1 item
  colormap: Colormap; // candidate_colormaps_1 item
}

const previewField = builtinFields()[0];

/** P3: gallery of candidate colormaps; [human select] picks one to develop further. */
export function IdeationGallery({ candidates, onSelect, disabled }: { candidates: Candidate[]; onSelect: (c: Candidate) => void; disabled: boolean }) {
  if (!candidates.length)
    return <p className="empty">Ask for suggestions to let the optimiser propose colormaps from scratch (no preferred colours, current settings).</p>;
  return (
    <div className="gallery">
      {candidates.map((c, i) => (
        <button key={c.id} className="candidate" onClick={() => onSelect(c)} disabled={disabled} title="Select this colormap to develop further">
          <Gradient colormap={c.colormap} height={36} />
          <FieldCanvas field={previewField} colormap={c.colormap} size={96} />
          <span>Suggestion {i + 1} — select</span>
        </button>
      ))}
    </div>
  );
}
