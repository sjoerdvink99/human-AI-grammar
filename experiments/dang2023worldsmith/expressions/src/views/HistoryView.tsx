// Processes 6 and 7: browse history, branch alternatives from a node, generate assets under a node.
import { useMemo, useRef, useState } from 'react';
import { actions, type Update } from '../App.tsx';
import { CandidateGrid } from '../components/CandidateGrid.tsx';
import { useCandidates } from '../useCandidates.ts';
import { svgDataUrl, uid } from '../shared/svg.ts';
import { expandHistory, extractFromNode } from '../shared/tools.ts';
import type { HistoryNode, Project } from '../shared/types.ts';

const COL_W = 210;
const ROW_H = 104;

/** Tidy left-to-right tree layout: depth → x, leaf order → y. */
function layoutTree(nodes: HistoryNode[]) {
  const kids = new Map<string | null, HistoryNode[]>();
  for (const n of nodes) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  const pos = new Map<string, { x: number; y: number }>();
  let leaf = 0;
  const visit = (n: HistoryNode, depth: number): number => {
    const ch = kids.get(n.id) ?? [];
    let y: number;
    if (!ch.length) y = leaf++ * ROW_H;
    else {
      const ys = ch.map((c) => visit(c, depth + 1));
      y = (ys[0] + ys[ys.length - 1]) / 2;
    }
    pos.set(n.id, { x: depth * COL_W, y });
    return y;
  };
  (kids.get(null) ?? []).forEach((r) => {
    visit(r, 0);
    leaf += 0.4; // gap between roots
  });
  return { pos, height: Math.max(1, leaf) * ROW_H, width: (Math.max(0, ...[...pos.values()].map((p) => p.x)) + COL_W) };
}

export function HistoryView({ project, update }: { project: Project; update: Update }) {
  const [nodeId, setNodeId] = useState<string | null>(null); // history_node
  const [altPrompt, setAltPrompt] = useState(''); // scene_prompt_2
  const [assetPrompt, setAssetPrompt] = useState(''); // asset_prompt_1
  const cands = useCandidates();
  const lastRun = useRef<() => void>(() => {});
  const { nodes } = project.history;
  const { pos, width, height } = useMemo(() => layoutTree(nodes), [nodes]);
  const node = nodes.find((n) => n.id === nodeId) ?? null;
  const extracted = node ? extractFromNode(project.history, node.id) : null;

  // P6 [human select] history_node_1 → [tool extract] scene_prompt_1 + tile_image_1
  const selectNode = (n: HistoryNode) => {
    setNodeId(n.id);
    setAltPrompt(extractFromNode(project.history, n.id).prompt);
  };

  // P6 [model modify]~ tile_image_1 + scene_prompt_2 → alternative_candidates_1, then [tool expand] → history_2
  const generateAlternatives = () => {
    if (!node || !extracted?.svg || !altPrompt.trim()) return;
    const parentId = node.id;
    const input = { tileSvg: extracted.svg, scenePrompt: altPrompt.trim() };
    const run = async () => {
      const { svgs } = await cands.start('modifyAlternative', `Alternatives: “${input.scenePrompt}”`, input, { kind: 'alt', prompt: input.scenePrompt });
      if (svgs.length) update((p) => ({ ...p, history: expandHistory(p.history, parentId, input.scenePrompt, svgs, 'image') }));
    };
    lastRun.current = run;
    run();
  };

  // P7 [human specify] asset_prompt_1 → [model generate]~ asset_candidates_1 → [tool expand] → history_3
  const generateAssets = () => {
    if (!node || !assetPrompt.trim()) return;
    const parentId = node.id;
    const prompt = assetPrompt.trim();
    const run = async () => {
      const { svgs } = await cands.start('generateAsset', `Asset candidates: “${prompt}”`, { assetPrompt: prompt }, { kind: 'asset', prompt });
      if (svgs.length) update((p) => ({ ...p, history: expandHistory(p.history, parentId, prompt, svgs, 'asset') }));
    };
    lastRun.current = run;
    run();
  };

  // [human select] alternative_tile_1 (new tile) or asset_1 (asset library)
  const select = (svg: string) => {
    const meta = cands.batch?.meta as { kind: 'alt' | 'asset'; prompt: string };
    if (meta.kind === 'alt') update((p) => actions.addTile(p, svg, meta.prompt, 'alternative'));
    else update((p) => ({ ...p, assets: [...p.assets, { id: uid('a'), prompt: meta.prompt, svg, createdAt: Date.now() }] }));
    cands.clear();
  };

  return (
    <div className="history">
      <section className="panel tree-panel">
        <header>
          <h2>Generation history</h2>
          <span className="small">Click a node to branch from it.</span>
        </header>
        {nodes.length === 0 ? (
          <p className="small">History appears after you generate tiles from text in the Tile Studio.</p>
        ) : (
          <div className="tree" style={{ width, height: height + 20 }}>
            <svg className="edges" width={width} height={height + 20}>
              {nodes
                .filter((n) => n.parentId && pos.has(n.parentId))
                .map((n) => {
                  const a = pos.get(n.parentId!)!;
                  const b = pos.get(n.id)!;
                  const x1 = a.x + 170;
                  const y1 = a.y + 40;
                  const x2 = b.x;
                  const y2 = b.y + 40;
                  return <path key={n.id} d={`M${x1} ${y1} C${x1 + 30} ${y1} ${x2 - 30} ${y2} ${x2} ${y2}`} />;
                })}
            </svg>
            {nodes.map((n) => {
              const p = pos.get(n.id);
              if (!p) return null;
              return (
                <button
                  key={n.id}
                  className={`hnode ${n.kind} ${n.id === nodeId ? 'on' : ''}`}
                  style={{ left: p.x, top: p.y }}
                  onClick={() => selectNode(n)}
                  title={n.prompt}
                >
                  {n.svg ? (
                    <img className={n.kind === 'asset' ? 'checker' : ''} src={svgDataUrl(n.svg)} alt={n.prompt} />
                  ) : (
                    <span>
                      {n.kind === 'asset-prompt' ? '◆ ' : '✎ '}
                      {n.prompt}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel node-panel">
        {!node ? (
          <p className="small">Select a node in the history.</p>
        ) : (
          <>
            <h3>Selected node</h3>
            {extracted?.svg && <img className={`big ${node.kind === 'asset' ? 'checker' : ''}`} src={svgDataUrl(extracted.svg)} alt="" />}
            <label className="small">Scene prompt (edit to create alternatives)</label>
            <textarea value={altPrompt} onChange={(e) => setAltPrompt(e.target.value)} />
            <button className="primary" disabled={!extracted?.svg || !altPrompt.trim() || cands.busy} onClick={generateAlternatives}>
              Generate alternatives
            </button>
            <hr />
            <label className="small">New asset to attach to this node</label>
            <input value={assetPrompt} onChange={(e) => setAssetPrompt(e.target.value)} placeholder="e.g. a stone lighthouse" />
            <button className="primary" disabled={!assetPrompt.trim() || cands.busy} onClick={generateAssets}>
              Generate assets
            </button>
          </>
        )}
      </section>

      <CandidateGrid
        batch={cands.batch}
        selectLabel={(cands.batch?.meta as { kind: string } | undefined)?.kind === 'asset' ? 'Add to assets' : 'Use as new tile'}
        onSelect={select}
        onRetry={cands.retry}
        onRegenerate={() => lastRun.current()}
        onDiscard={cands.clear}
        checker={(cands.batch?.meta as { kind: string } | undefined)?.kind === 'asset'}
      />
    </div>
  );
}
