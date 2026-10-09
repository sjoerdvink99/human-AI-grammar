// Collections of visuals: r28* (process 4, with [human select] → r29) and r33* (process 5).
import { layoutTree } from '../../shared/graph.ts';
import type { TreeNode } from '../../shared/types.ts';
import { TreeSvg } from './TreeSvg.tsx';

export interface GalleryItem {
  key: string;
  title: string;
  root: TreeNode;
  color: string;
}

function Thumb({ root, color }: { root: TreeNode; color: string }) {
  const layout = layoutTree(root, () => 0, { colWidth: 190, nodeWidth: 170, maxChars: 26 });
  return (
    <div className="thumb">
      <TreeSvg layout={layout} colorOverride={color} scale={0.8} />
    </div>
  );
}

interface Props {
  title: string;
  subtitle?: string;
  items: GalleryItem[];
  loading?: string | null;
  pinnedKey?: string | null;
  onPin?: (key: string) => void;
  onClose: () => void;
}

export function Gallery({ title, subtitle, items, loading, pinnedKey, onPin, onClose }: Props) {
  return (
    <section className="gallery">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <div className="sub">{subtitle}</div>}
        </div>
        <button className="link" onClick={onClose} aria-label="Close">✕</button>
      </div>
      {loading && <div className="loading">{loading}</div>}
      <div className="cards">
        {items.map((it) => (
          <div key={it.key} className={`card${pinnedKey === it.key ? ' pinned' : ''}`}>
            <div className="card-head">
              <span className="card-title" style={{ color: it.color }}>{it.title}</span>
              {onPin && (
                <button className={pinnedKey === it.key ? 'on small' : 'small'} onClick={() => onPin(it.key)}>
                  {pinnedKey === it.key ? 'Selected' : 'Select'}
                </button>
              )}
            </div>
            <Thumb root={it.root} color={it.color} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function PinnedView({ item, onUnpin }: { item: GalleryItem; onUnpin: () => void }) {
  return (
    <section className="panel pinned-view">
      <div className="panel-head">
        <h2>Selected alternative</h2>
        <button className="link" onClick={onUnpin} aria-label="Unselect">✕</button>
      </div>
      <div className="sub">{item.title} — compare with the branch in the map</div>
      <Thumb root={item.root} color={item.color} />
    </section>
  );
}
