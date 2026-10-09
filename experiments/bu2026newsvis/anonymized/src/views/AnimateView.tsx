// Process 9: r18 + r7 + r2* + r22* → [model_1 generate]~ → r23* + r18 → [tool_3 translate] → r24 + r23*
//            → [tool_5 match] → r25* → [tool_4 translate] → r25* + r26* + r27* → [tool_5 execute] → r28
// Process 10: r23* + r28 → [human modify] → r23_2* → [tool_4 translate] → r26_2* + r27_2* → [tool_5 execute] → r28_2
import React, { useEffect, useState } from "react";
import { post } from "../api";
import { ChartPlayer } from "../components/ChartPlayer";
import { Empty, Panel, Status, StepButton } from "../components/Step";
import { useProject, useStep } from "../store";
import { ANIMATION_TYPES, last, type AnimatedChart, type AudioClip, type BoundSegment, type SceneGraph, type SceneNode, type Segment, type Timing } from "../../shared/types";

function GraphOutline({ graph }: { graph: SceneGraph }) {
  const children = new Map<string | null, SceneNode[]>();
  for (const n of graph.nodes) children.set(n.parent, [...(children.get(n.parent) ?? []), n]);
  const render = (parent: string | null, depth: number): React.ReactElement[] =>
    (children.get(parent) ?? []).map((n) => {
      const kids = children.get(n.id) ?? [];
      const label = n.datum ? JSON.stringify(n.datum).slice(0, 70) : `${n.mark}${n.role ? ` · ${n.role}` : ""}`;
      return kids.length ? (
        <details key={n.id} open={depth < 1}>
          <summary><code>{n.id}</code> {label} <small className="muted">({kids.length})</small></summary>
          <div className="indent">{render(n.id, depth + 1)}</div>
        </details>
      ) : <div key={n.id} className="leaf"><code>{n.id}</code> {label}</div>;
    });
  return <div className="outline-tree">{render(null, 0)}</div>;
}

export function AnimateView() {
  const { project, update } = useProject();
  const { busy, error, run } = useStep();
  const outline = last(project.outlineVersions);
  const svg = last(project.chartSvgVersions);
  const segments = last(project.segmentVersions);
  const [draft, setDraft] = useState<Segment[] | undefined>(segments);
  const [shownVersion, setShownVersion] = useState<number | null>(null);
  useEffect(() => setDraft(segments), [segments]);

  if (!outline || !svg || !project.chartSpec) return <div className="view"><Empty>Render a chart in “Chart” first (process 7).</Empty></div>;

  const table = last(project.tableVersions);
  const chartArgs = { spec: project.chartSpec, table, config: project.chartConfig };

  const ttsAndExecute = async (bound: BoundSegment[], graph: SceneGraph) => {
    const { audio, timings } = await post<{ audio: AudioClip[]; timings: Timing[] }>("/api/p9/tts", { segments: bound.map((b) => ({ index: b.index, text: b.text })) });
    const r28 = await post<AnimatedChart>("/api/p9/execute", { svg, sceneGraph: graph, boundSegments: bound, audio, timings });
    return { audio, timings, r28 };
  };

  const runAll = () => run("process 9", async () => {
    const r23 = await post<Segment[]>("/api/p9/segments", { spec: project.chartSpec, outline, questions: project.questions, animationTypes: project.animationTypes });
    update({ segmentVersions: [r23] });
    const r24 = await post<SceneGraph>("/api/p9/translate-graph", chartArgs);
    update({ sceneGraph: r24 });
    const r25 = await post<BoundSegment[]>("/api/p9/match", { segments: r23, sceneGraph: r24 });
    update({ boundSegments: r25 });
    const { audio, timings, r28 } = await ttsAndExecute(r25, r24);
    update({ audio, timings, animatedVersions: [r28] });
  });

  // Process 10: edited text/animation/note are carried onto the existing bindings (targets stay bound).
  const applyEdits = () => run("process 10", async () => {
    if (!draft || !project.sceneGraph) return;
    const bound: BoundSegment[] = draft.map((s, i) => ({ ...project.boundSegments[i], ...s, index: i }));
    const { audio, timings, r28 } = await ttsAndExecute(bound, project.sceneGraph);
    update((p) => ({ segmentVersions: [...p.segmentVersions, draft], boundSegments: bound, audio, timings, animatedVersions: [...p.animatedVersions, r28] }));
  });

  const versions = project.animatedVersions;
  const shown = shownVersion !== null ? versions[shownVersion] : last(versions);
  const dirty = JSON.stringify(draft) !== JSON.stringify(segments);
  const types = project.animationTypes;

  return (
    <div className="view">
      <div className="toolbar">
        <span>Animation types (r22):</span>
        {ANIMATION_TYPES.map((a) => (
          <label key={a} className="toggle">
            <input type="checkbox" checked={types.includes(a)} onChange={(e) => update({ animationTypes: e.target.checked ? [...types, a] : types.filter((x) => x !== a) })} /> {a}
          </label>
        ))}
        <button className="primary" disabled={!!busy || !types.length} onClick={runAll}>▶ Narrate & animate chart (process 9)</button>
      </div>
      <div className="toolbar small">
        <StepButton op="model_1 generate" generative label="Segments" busy={busy} disabled={!types.length} onClick={() => run("model_1 generate", async () => {
          const r23 = await post<Segment[]>("/api/p9/segments", { spec: project.chartSpec, outline, questions: project.questions, animationTypes: types });
          update({ segmentVersions: [r23], boundSegments: [], animatedVersions: [] });
        })} />
        <StepButton op="tool_3 translate" label="Scene graph" busy={busy} onClick={() => run("tool_3 translate", async () => { update({ sceneGraph: await post<SceneGraph>("/api/p9/translate-graph", chartArgs) }); })} />
        <StepButton op="tool_5 match" label="Link" busy={busy} disabled={!segments || !project.sceneGraph} onClick={() => run("tool_5 match", async () => { update({ boundSegments: await post<BoundSegment[]>("/api/p9/match", { segments, sceneGraph: project.sceneGraph }) }); })} />
        <StepButton op="tool_4 translate" label="Speech + execute" busy={busy} disabled={!project.boundSegments.length} onClick={() => run("tool_4 translate", async () => {
          const { audio, timings, r28 } = await ttsAndExecute(project.boundSegments, project.sceneGraph!);
          update({ audio, timings, animatedVersions: [r28] });
        })} />
      </div>
      <Status busy={busy} error={error} />

      <div className="cols wide-left">
        <Panel title="Animated chart" rep={versions.length ? `r28_${shownVersion !== null ? shownVersion + 1 : versions.length}` : "r28"} actions={versions.length > 1 && (
          <select value={shownVersion ?? versions.length - 1} onChange={(e) => setShownVersion(Number(e.target.value) === versions.length - 1 ? null : Number(e.target.value))}>
            {versions.map((_, i) => <option key={i} value={i}>r28_{i + 1}</option>)}
          </select>
        )}>
          {shown ? <ChartPlayer key={JSON.stringify(shown.timeline.map((x) => x.start))} chart={shown} /> : <Empty>Not generated yet.</Empty>}
        </Panel>
        <Panel title="Narration segments" rep={segments ? `r23_${project.segmentVersions.length}` : "r23"} actions={draft && (
          <button className="primary" disabled={!dirty || !!busy || !project.boundSegments.length} onClick={applyEdits}>Apply edits → r28_{versions.length + 1}</button>
        )}>
          {!draft ? <Empty>No segments yet.</Empty> : draft.map((s, i) => {
            const b = project.boundSegments[i];
            return (
              <div key={i} className="segment">
                <div className="row">
                  <b>{i + 1}</b>
                  <select value={s.animation} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, animation: e.target.value as Segment["animation"] } : x)))}>
                    {ANIMATION_TYPES.map((a) => <option key={a} disabled={!types.includes(a)}>{a}</option>)}
                  </select>
                  <small className="muted" title="r25 binding">→ {s.target.field}: {s.target.values.join(", ") || "all"} {b ? `· ${b.nodeIds.length} element(s)` : ""}</small>
                </div>
                <textarea rows={2} value={s.text} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                {s.animation === "annotate" && <input placeholder="callout" value={s.note} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />}
              </div>
            );
          })}
        </Panel>
      </div>
      <Panel title="Chart scene graph" rep="r24">
        {project.sceneGraph ? <GraphOutline graph={project.sceneGraph} /> : <Empty>Not translated yet.</Empty>}
      </Panel>
    </div>
  );
}
