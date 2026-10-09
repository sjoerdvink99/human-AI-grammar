// Process 1:
// (r1 + r2 + r3*) -> [human select] -> (+ r4) -> [tool_1 select] -> (r5 + r6) -> [model_1 generate]~ -> (r5 + r6 + r7)
import { useEffect, useMemo, useState } from "react";
import type { Illustration, Project, StoryGraph } from "../../shared/types";
import { post, uid } from "../api";
import type { UpdateProject } from "../App";
import { Spinner, SvgImage } from "./SvgImage";

const NODE_W = 160;
const NODE_H = 150;

/** Layered layout: x = longest-path depth from a root, y = order within the layer. */
function layout(graph: StoryGraph) {
  const depth = new Map<string, number>();
  const incoming = new Map(graph.nodes.map((n) => [n.id, 0]));
  graph.links.forEach((l) => incoming.set(l.target, (incoming.get(l.target) ?? 0) + 1));
  const visit = (id: string, d: number, seen: Set<string>) => {
    if (seen.has(id)) return;
    if ((depth.get(id) ?? -1) >= d) return;
    depth.set(id, d);
    const next = new Set(seen).add(id);
    graph.links.filter((l) => l.source === id).forEach((l) => visit(l.target, d + 1, next));
  };
  graph.nodes.filter((n) => !incoming.get(n.id)).forEach((n) => visit(n.id, 0, new Set()));
  graph.nodes.forEach((n) => depth.has(n.id) || visit(n.id, 0, new Set()));
  const perLayer = new Map<number, number>();
  const pos = new Map<string, { x: number; y: number }>();
  graph.nodes.forEach((n) => {
    const d = depth.get(n.id) ?? 0;
    const k = perLayer.get(d) ?? 0;
    perLayer.set(d, k + 1);
    pos.set(n.id, { x: 20 + d * (NODE_W + 60), y: 20 + k * (NODE_H + 30) });
  });
  const width = Math.max(...[...pos.values()].map((p) => p.x + NODE_W + 20), 300);
  const height = Math.max(...[...pos.values()].map((p) => p.y + NODE_H + 20), 200);
  return { pos, width, height };
}

const svgUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function Storyboard({
  project,
  update,
  onOpenInStudio,
}: {
  project: Project;
  update: UpdateProject;
  onOpenInStudio: (sceneId: string) => void;
}) {
  const { storyGraph, illustrations } = project;
  const [sceneSelection, setSceneSelection] = useState<string | null>(null); // r4
  const [selected, setSelected] = useState<{ scenePassage: string; sceneIllustration: Illustration | null } | null>(null); // r5 + r6
  const [busy, setBusy] = useState<"select" | "caption" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { pos, width, height } = useMemo(() => layout(storyGraph), [storyGraph]);
  const scene = storyGraph.nodes.find((n) => n.id === sceneSelection);

  // tool_1 select runs whenever the selection (or the story / graph it reads) changes.
  useEffect(() => {
    if (!sceneSelection) return;
    let cancelled = false;
    setBusy("select");
    post<{ scenePassage: string; sceneIllustration: Illustration | null }>("/api/p1/select", {
      story: project.story,
      storyGraph,
      illustrations,
      sceneId: sceneSelection,
    })
      .then((r) => !cancelled && setSelected(r))
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setBusy(null));
    return () => {
      cancelled = true;
    };
  }, [sceneSelection, project.story, storyGraph, illustrations]);

  // model_1 generate~: caption from r5 + r6 only.
  const generateCaption = async () => {
    if (!selected || !sceneSelection) return;
    setBusy("caption");
    setError(null);
    try {
      const { caption } = await post<{ caption: string }>("/api/p1/caption", {
        scenePassage: selected.scenePassage,
        sceneSvg: selected.sceneIllustration?.svg ?? null,
      });
      update((p) => ({
        ...p,
        storyGraph: {
          ...p.storyGraph,
          nodes: p.storyGraph.nodes.map((n) => (n.id === sceneSelection ? { ...n, caption } : n)),
        },
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const patchScene = (patch: Partial<(typeof storyGraph.nodes)[number]>) =>
    update((p) => ({
      ...p,
      storyGraph: { ...p.storyGraph, nodes: p.storyGraph.nodes.map((n) => (n.id === sceneSelection ? { ...n, ...patch } : n)) },
    }));

  const addScene = () => {
    const id = uid("scene");
    const last = storyGraph.nodes[storyGraph.nodes.length - 1];
    const start = last ? last.paragraphs[1] + 1 : 0;
    update((p) => ({
      ...p,
      storyGraph: {
        nodes: [...p.storyGraph.nodes, { id, title: "New scene", paragraphs: [start, start], illustrationId: null }],
        links: last ? [...p.storyGraph.links, { source: last.id, target: id, label: "then" }] : p.storyGraph.links,
      },
    }));
    setSceneSelection(id);
  };

  const deleteScene = () => {
    if (!sceneSelection) return;
    update((p) => ({
      ...p,
      storyGraph: {
        nodes: p.storyGraph.nodes.filter((n) => n.id !== sceneSelection),
        links: p.storyGraph.links.filter((l) => l.source !== sceneSelection && l.target !== sceneSelection),
      },
    }));
    setSceneSelection(null);
    setSelected(null);
  };

  return (
    <div className="storyboard">
      <div className="panel">
        <div className="panel-head">
          <h2>Scene graph</h2>
          <span className="muted">Click a scene to select it</span>
          <button className="ghost small" onClick={addScene}>
            + Add scene
          </button>
        </div>
        <div className="graph-scroll">
          <svg className="graph" width={width} height={height}>
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0 L10 5 L0 10z" fill="#9a8f7a" />
              </marker>
            </defs>
            {storyGraph.links.map((l, i) => {
              const a = pos.get(l.source);
              const b = pos.get(l.target);
              if (!a || !b) return null;
              const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
              return (
                <g key={i}>
                  <path d={`M${x1} ${y1} C${x1 + 30} ${y1} ${x2 - 30} ${y2} ${x2 - 2} ${y2}`} stroke="#9a8f7a" fill="none" markerEnd="url(#arrow)" />
                  {l.label && (
                    <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} className="link-label" textAnchor="middle">
                      {l.label}
                    </text>
                  )}
                </g>
              );
            })}
            {storyGraph.nodes.map((n) => {
              const p = pos.get(n.id)!;
              const ill = illustrations.find((i) => i.id === n.illustrationId);
              return (
                <g key={n.id} className={`node ${n.id === sceneSelection ? "selected" : ""}`} onClick={() => setSceneSelection(n.id)}>
                  <rect x={p.x} y={p.y} width={NODE_W} height={NODE_H} rx={10} />
                  {ill ? (
                    <image href={svgUri(ill.svg)} x={p.x + 8} y={p.y + 8} width={NODE_W - 16} height={(NODE_W - 16) * 0.75} />
                  ) : (
                    <text x={p.x + NODE_W / 2} y={p.y + 60} textAnchor="middle" className="muted-text">
                      no illustration
                    </text>
                  )}
                  <text x={p.x + 10} y={p.y + NODE_H - 12} className="node-title">
                    {n.title.length > 22 ? n.title.slice(0, 21) + "…" : n.title}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {scene && (
        <div className="panel scene-detail">
          <div className="panel-head">
            <input className="title-input" value={scene.title} onChange={(e) => patchScene({ title: e.target.value })} />
            <label className="muted small">
              paragraphs
              <input type="number" min={1} value={scene.paragraphs[0] + 1}
                onChange={(e) => patchScene({ paragraphs: [Math.max(0, +e.target.value - 1), scene.paragraphs[1]] })} />
              –
              <input type="number" min={1} value={scene.paragraphs[1] + 1}
                onChange={(e) => patchScene({ paragraphs: [scene.paragraphs[0], Math.max(0, +e.target.value - 1)] })} />
            </label>
            <button className="ghost small" onClick={deleteScene}>Delete</button>
          </div>
          {busy === "select" && !selected ? (
            <Spinner label="Selecting scene…" />
          ) : (
            selected && (
              <div className="scene-grid">
                <div>
                  <SvgImage svg={selected.sceneIllustration?.svg} alt={scene.title} className="large" />
                  <button className="ghost small" onClick={() => onOpenInStudio(scene.id)}>
                    Edit illustration in studio →
                  </button>
                </div>
                <div>
                  <h3>Passage</h3>
                  <p className="passage">{selected.scenePassage || <em className="muted">No paragraphs in this range.</em>}</p>
                  <h3>Caption</h3>
                  {scene.caption ? <p className="caption">{scene.caption}</p> : <p className="muted">No caption yet.</p>}
                  <div className="row">
                    <button className="primary" disabled={!!busy || !selected.scenePassage} onClick={generateCaption}>
                      {scene.caption ? "Regenerate caption" : "Generate caption"}
                    </button>
                    {busy === "caption" && <Spinner label="Writing caption…" />}
                  </div>
                </div>
              </div>
            )
          )}
          {error && <div className="error">{error}</div>}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <h2>Illustrations</h2>
          <span className="muted">{illustrations.length} in the project</span>
        </div>
        <div className="gallery">
          {illustrations.map((i) => {
            const s = storyGraph.nodes.find((n) => n.illustrationId === i.id);
            return (
              <figure key={i.id} className={s ? "in-use" : ""} onClick={() => s && setSceneSelection(s.id)}>
                <SvgImage svg={i.svg} alt={i.prompt ?? "illustration"} />
                <figcaption>{s ? s.title : "unused"}</figcaption>
              </figure>
            );
          })}
        </div>
      </div>
    </div>
  );
}
