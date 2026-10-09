// Human [specify] steps on a selected node: r11 (process 2), r17 (process 3), r30 (process 5).
import { useState } from 'react';
import {
  EXPAND_DIRECTIONS,
  VARIANT_ANGLES,
  type BranchTree,
  type ExpandSpec,
  type NodeSelection,
  type VariantSpec,
} from '../../shared/types.ts';

type Tab = 'expand' | 'own' | 'variants';

interface Props {
  selection: NodeSelection;
  tree: BranchTree;
  busy: string | null;
  onExpand: (spec: ExpandSpec) => void;
  onBuildOn: (userIdea: string) => void;
  onVariants: (spec: VariantSpec) => void;
  onClear: () => void;
}

export function NodePanel({ selection, tree, busy, onExpand, onBuildOn, onVariants, onClear }: Props) {
  const [tab, setTab] = useState<Tab>('expand');
  const [expand, setExpand] = useState<ExpandSpec>({ direction: 'deeper', count: 3, guidance: '' });
  const [own, setOwn] = useState('');
  const [variant, setVariant] = useState<VariantSpec>({ variants: 3, childrenPerVariant: 3, angle: 'mixed', guidance: '' });
  // Process 3 starts from r14: a tree that process 2 has expanded.
  const canBuildOn = !!tree.expanded;

  return (
    <section className="panel node-panel">
      <div className="panel-head">
        <h2>Selected node</h2>
        <button className="link" onClick={onClear} aria-label="Clear selection">✕</button>
      </div>
      <div className="sel-path">{selection.path.slice(0, -1).join(' › ')}</div>
      <div className="sel-text">{selection.text}</div>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'expand'} className={tab === 'expand' ? 'on' : ''} onClick={() => setTab('expand')}>Expand</button>
        <button role="tab" aria-selected={tab === 'own'} className={tab === 'own' ? 'on' : ''} onClick={() => setTab('own')}>Add my idea</button>
        <button role="tab" aria-selected={tab === 'variants'} className={tab === 'variants' ? 'on' : ''} onClick={() => setTab('variants')}>Variants</button>
      </div>

      {tab === 'expand' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onExpand(expand);
          }}
        >
          <div className="seg">
            {EXPAND_DIRECTIONS.map((d) => (
              <button type="button" key={d} className={expand.direction === d ? 'on' : ''} onClick={() => setExpand({ ...expand, direction: d })}>
                {d}
              </button>
            ))}
          </div>
          <label className="num-field inline">
            <span>How many</span>
            <input type="number" min={1} max={6} value={expand.count} onChange={(e) => setExpand({ ...expand, count: Math.max(1, Math.min(6, Number(e.target.value))) })} />
          </label>
          <label>
            <span>Guidance (optional)</span>
            <textarea rows={2} value={expand.guidance} onChange={(e) => setExpand({ ...expand, guidance: e.target.value })} />
          </label>
          <button className="primary" disabled={!!busy}>{busy === 'expand' ? 'Expanding…' : 'Expand node'}</button>
        </form>
      )}

      {tab === 'own' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (own.trim()) {
              onBuildOn(own);
              setOwn('');
            }
          }}
        >
          {!canBuildOn ? (
            <p className="hint">Expand a node in this branch first — your own ideas are added to branches you have already developed.</p>
          ) : (
            <>
              <label>
                <span>Your idea (added under the selected node)</span>
                <textarea rows={3} value={own} maxLength={500} onChange={(e) => setOwn(e.target.value)} placeholder="Write your own idea…" />
              </label>
              <button className="primary" disabled={!!busy || !own.trim()}>{busy === 'own' ? 'Building on it…' : 'Add & build on it'}</button>
            </>
          )}
        </form>
      )}

      {tab === 'variants' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onVariants(variant);
          }}
        >
          <div className="seg">
            {VARIANT_ANGLES.map((a) => (
              <button type="button" key={a} className={variant.angle === a ? 'on' : ''} onClick={() => setVariant({ ...variant, angle: a })}>
                {a}
              </button>
            ))}
          </div>
          <div className="num-row">
            <label className="num-field">
              <span>Variants</span>
              <input type="number" min={2} max={4} value={variant.variants} onChange={(e) => setVariant({ ...variant, variants: Math.max(2, Math.min(4, Number(e.target.value))) })} />
            </label>
            <label className="num-field">
              <span>Items each</span>
              <input type="number" min={2} max={5} value={variant.childrenPerVariant} onChange={(e) => setVariant({ ...variant, childrenPerVariant: Math.max(2, Math.min(5, Number(e.target.value))) })} />
            </label>
          </div>
          <label>
            <span>Guidance (optional)</span>
            <textarea rows={2} value={variant.guidance} onChange={(e) => setVariant({ ...variant, guidance: e.target.value })} />
          </label>
          <button className="primary" disabled={!!busy}>{busy === 'variants' ? 'Generating variants…' : 'Show variants'}</button>
        </form>
      )}
    </section>
  );
}
