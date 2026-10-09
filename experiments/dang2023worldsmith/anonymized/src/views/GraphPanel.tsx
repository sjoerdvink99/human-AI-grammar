// Exploration graph r12.
// Process 6: select node (r13) -> [tool extract] (r1, r3) -> [human modify] (r1_2) -> [model modify]~ (r14)*
//            -> [tool expand] (r12_2) -> [human select] (r15)
// Process 7: select node (r13_2) -> [human specify] (r16) -> [model generate]~ (r17)* -> [tool expand] (r12_3)
//            -> [human select] (r18, picked with "⧉ blend" and used by process 8)
import { useMemo, useState } from 'react';
import type { GraphNode } from '../../shared/types.ts';
import { useCollection, type Slot } from '../api.ts';
import { CountPicker } from '../components/CandidateGrid.tsx';
import { VisualImg } from '../components/VisualImg.tsx';
import { setWorking, useApp, type AppState } from '../state.tsx';
import { expandGraph, extractNode, layoutGraph, lineage } from '../tools/graph.ts';

const COL = 120;
const ROW = 92;
const THUMB = 76;

export function GraphPanel({ onBlend }: { onBlend: () => void }) {
  const { state, update } = useApp();
  const [n, setN] = useState(2);
  const [branch, setBranch] = useState(''); // r16
  const revise = useCollection(); // r14*
  const gen = useCollection(); // r17*
  const [pendingParent, setPendingParent] = useState<string | null>(null);

  const { items, width, height } = useMemo(() => layoutGraph(state.graph, COL, ROW), [state.graph]);
  const pos = useMemo(() => new Map(items.map((p) => [p.node.id, p])), [items]);
  const selected = state.graph.nodes.find((n) => n.id === state.selectedNodeId) ?? null;

  /** [human select] + [tool extract]: selecting a node makes its prompt and image the current r1 and r3. */
  const selectNode = (node: GraphNode) =>
    update((s) => {
      const { prompt, image } = extractNode(s.graph, node.id);
      let next: AppState = { ...s, selectedNodeId: node.id, prompt };
      if (image) next = setWorking(next, image, 'graph node');
      return next;
    });

  const runAndExpand = async (kind: 'revise' | 'branch') => {
    if (!selected) return;
    const parentId = selected.id;
    setPendingParent(parentId);
    let visuals;
    let prompt: string;
    if (kind === 'revise') {
      const { image } = extractNode(state.graph, parentId);
      prompt = state.prompt.trim(); // r1_2
      visuals = image
        ? await revise.run({ op: 'modifyFromNode', image, prompt }, n)
        : await revise.run({ op: 'generateFromPrompt', prompt }, n);
    } else {
      prompt = branch.trim(); // r16
      visuals = await gen.run({ op: 'generateBranch', instruction: prompt, lineage: lineage(state.graph, parentId) }, n);
    }
    setPendingParent(null);
    if (!visuals.length) return;
    // [tool expand]
    update((s) => ({ ...s, graph: expandGraph(s.graph, parentId, prompt, kind === 'revise' ? 'modify' : 'branch', visuals).graph }));
  };

  const pending: Slot[] = [...revise.slots, ...gen.slots].filter((s) => s.status !== 'done');
  const errors = pending.filter((s) => s.status === 'error') as { status: 'error'; error: string }[];

  return (
    <section className="panel graph">
      <h2>
        <span className="tag">P5–7</span> Exploration graph
      </h2>
      {state.graph.nodes.length === 0 ? (
        <p className="hint">Every prompt and its generations are added here automatically. Click a node to continue from it.</p>
      ) : (
        <div className="graphview">
          <div style={{ position: 'relative', width: width + THUMB + 12, height: height + 12 }}>
          <svg width={width + THUMB} height={height + 10} className="links">
            {items.map(({ node, x, y }) => {
              const p = node.parentId ? pos.get(node.parentId) : undefined;
              if (!p) return null;
              const x1 = p.x + THUMB;
              const y1 = p.y + THUMB / 2;
              const x2 = x;
              const y2 = y + THUMB / 2;
              return <path key={node.id} d={`M${x1} ${y1} C${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`} />;
            })}
          </svg>
          {items.map(({ node, x, y }) => (
            <div
              key={node.id}
              className={`gnode ${node.type} ${node.id === state.selectedNodeId ? 'sel' : ''} ${node.id === pendingParent ? 'pending' : ''}`}
              style={{ left: x, top: y, width: THUMB, height: THUMB }}
              onClick={() => selectNode(node)}
              title={`${node.type === 'image' ? node.op + ': ' : ''}${node.prompt}`}
            >
              {node.type === 'image' ? (
                <>
                  <VisualImg visual={node.image} size={THUMB} />
                  <button
                    className="blendbtn"
                    title="Use as the image to blend into the working image (P8)"
                    onClick={(e) => {
                      e.stopPropagation();
                      update((s) => ({ ...s, blendSource: node.image }));
                      onBlend();
                    }}
                  >
                    ⧉ blend
                  </button>
                </>
              ) : (
                <div className="ptext">{node.prompt}</div>
              )}
            </div>
          ))}
          </div>
        </div>
      )}

      {selected && (
        <div className="inspector">
          <h3>Selected node</h3>
          <label>
            <span className="tag">P6</span> Edit the prompt, then revise this image
            <textarea rows={3} value={state.prompt} onChange={(e) => update((s) => ({ ...s, prompt: e.target.value }))} />
          </label>
          <div className="row">
            <button className="primary" disabled={revise.busy || !state.prompt.trim()} onClick={() => runAndExpand('revise')}>
              {revise.busy ? 'Revising…' : 'Revise from node'}
            </button>
            <CountPicker n={n} setN={setN} />
          </div>
          <label>
            <span className="tag">P7</span> Branch with a new instruction
            <textarea rows={2} value={branch} placeholder="e.g. the same scene in winter" onChange={(e) => setBranch(e.target.value)} />
          </label>
          <button className="primary" disabled={gen.busy || !branch.trim()} onClick={() => runAndExpand('branch')}>
            {gen.busy ? 'Generating…' : 'Generate branch'}
          </button>
          {pending.length > 0 && (
            <p className="muted">
              {pending.filter((s) => s.status === 'loading').length > 0 && (
                <>
                  <span className="spinner inline" /> drawing {pending.filter((s) => s.status === 'loading').length} candidate(s)…{' '}
                </>
              )}
              {errors.length > 0 && <span className="err">{errors.length} failed: {errors[0].error.slice(0, 80)}</span>}
            </p>
          )}
          <p className="muted small">New candidates are added as children of the selected node. Click one to select it.</p>
        </div>
      )}
    </section>
  );
}
