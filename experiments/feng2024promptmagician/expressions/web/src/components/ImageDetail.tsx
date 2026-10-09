// Process 6: inspected_image → image_metadata (tool extract) → image_detail_view (tool translate).
// Process 8: generated images can be chosen as final_image here.
import type { ImageItem } from '../../../shared/types';
import { svgUrl } from '../lib/api';

// [tool extract] → image_metadata_1
export function extractMetadata(img: ImageItem, rating?: number) {
  return {
    Source: img.source === 'generated' ? 'Generated (this round)' : `DiffusionDB ${img.id}`,
    'Guidance scale': img.cfg,
    Steps: img.steps,
    Sampler: img.sampler,
    Seed: img.seed,
    ...(img.similarity !== undefined ? { 'Similarity to prompt': img.similarity.toFixed(3) } : {}),
    ...(rating !== undefined ? { 'Evaluation rating': rating.toFixed(3) } : {}),
  } as Record<string, string | number>;
}

export function ImageDetail({ img, rating, onClose, onChooseFinal }: {
  img: ImageItem;
  rating?: number;
  onClose: () => void;
  onChooseFinal: (img: ImageItem) => void;
}) {
  const meta = extractMetadata(img, rating);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <img src={svgUrl(img.svg)} className="big" />
        <div className="modal-side">
          <h3>{img.source === 'generated' ? 'Generated image' : 'DiffusionDB image'}</h3>
          <p className="prompt-text">{img.prompt}</p>
          <table className="meta-table">
            <tbody>
              {Object.entries(meta).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
            </tbody>
          </table>
          <div className="row">
            {img.source === 'generated' && (
              <button className="primary" onClick={() => onChooseFinal(img)}>Choose as final image</button>
            )}
            <button onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>
  );
}
