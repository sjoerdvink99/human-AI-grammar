// (…_candidates)* → [human select]: review candidates and choose one
import { useStore } from '../store';
import { svgDataUrl } from '../tools';
import type { HistoryNode } from '../types';

const LABEL: Record<string, string> = {
  text: 'tile_candidates (from text)',
  sketch: 'sketch_candidates (from sketch)',
  'sketch-refine': 'sketch_candidates (refined with sketch)',
  regions: 'region_candidates (painted regions)',
  branch: 'alternative_candidates (branch)',
  asset: 'asset_candidates',
  'asset-blend': 'asset_blend_candidates',
};

export function CandidateGallery({ tileId, node, onRegenerate }: { tileId: string; node?: HistoryNode; onRegenerate?(): void }) {
  const choose = useStore((s) => s.chooseCandidate);
  if (!node) return <div className="gallery empty">Generate to see candidates here.</div>;
  const isAsset = node.inputs.kind === 'asset';
  return (
    <div className="gallery">
      <div className="gallery-head">
        <span className="muted">{LABEL[node.inputs.kind]} — “{node.inputs.prompt.slice(0, 80)}”</span>
        {onRegenerate && <button className="ghost" onClick={onRegenerate} disabled={node.candidates.some((c) => c.status === 'pending')}>↻ More like this</button>}
      </div>
      <div className="gallery-grid">
        {node.candidates.map((c) => (
          <div key={c.id} className={'cand' + (node.chosenId === c.id ? ' chosen' : '')}>
            {c.status === 'pending' && <div className="cand-ph"><div className="spinner" />generating…</div>}
            {c.status === 'error' && <div className="cand-ph err" title={c.error}>failed: {c.error?.slice(0, 120)}</div>}
            {c.status === 'ok' && c.svg && (
              <>
                <img src={svgDataUrl(c.svg)} alt="candidate" />
                <button onClick={() => choose(tileId, node.id, c.id)}>
                  {node.chosenId === c.id ? (isAsset ? '✓ In library' : '✓ Current tile') : isAsset ? 'Save as asset' : 'Use for tile'}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
