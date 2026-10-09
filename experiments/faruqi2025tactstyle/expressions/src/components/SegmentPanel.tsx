import { useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import type { Heightfield, VaeWeights } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import type { TextureImage } from "../lib/image.ts";
import { colorMesh, coloredMeshSummary, displaceMesh, exportStl, withBaseNormals } from "../lib/mesh.ts";
import { segmentDisplayGeometry, segmentMesh, vertexMask, type Segmentation } from "../lib/segment.ts";
import { MeshViewer, type ViewItem } from "./MeshViewer.tsx";
import { MagnificationSlider, TexturePicker } from "./TexturePicker.tsx";
import { HeightfieldImage, Step, type StepStatus } from "./common.tsx";
import type { MeshPipeline } from "../App.tsx";

export interface Round { segment: number; texture: string; magnification: number; heightfield: Heightfield }

/**
 * Process 3 (loop): prepared_mesh -> [tool_3 decompose] segments* -> [human select] selected_segment
 * -> [human specify] segment_prompt + segment_magnification -> [tool_3 modify] segment_colored_mesh
 * -> [model generate]~ segment_heightfield -> [tool_1 modify] prepared_mesh (next version) -> …
 * Process 4: prepared_mesh + segments -> [tool_1 translate] segment_preview -> [tool_1 execute] exported_segment_mesh
 */
export function SegmentPanel({ weights, pipeline, onCommit, onRevert }: {
  weights: VaeWeights | null;
  pipeline: MeshPipeline;
  onCommit: (g: THREE.BufferGeometry, round: Round) => void;
  onRevert: (version: number) => void;
}) {
  const { preparedVersions, rounds, meshName } = pipeline;
  const base = preparedVersions[0] ?? null;
  const current = preparedVersions[preparedVersions.length - 1] ?? null;
  const [segments, setSegments] = useState<Segmentation | null>(null);
  const [decomposing, setDecomposing] = useState(false);
  const [selectedSegment, setSelectedSegment] = useState<number | null>(null);
  const [segmentPrompt, setSegmentPrompt] = useState<TextureImage | null>(null);
  const [segmentMagnification, setSegmentMagnification] = useState(1.5);
  const [segmentColoredMesh, setSegmentColoredMesh] = useState<THREE.BufferGeometry | null>(null);
  const [segmentHeightfield, setSegmentHeightfield] = useState<Heightfield | null>(null);
  const [genStatus, setGenStatus] = useState<StepStatus>("todo");
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"segments" | "colored" | "preview">("segments");
  const segOf = useRef<THREE.BufferGeometry | null>(null);

  // [tool_3 decompose] runs automatically when a prepared mesh is available
  useEffect(() => {
    if (!base || segOf.current === base) return;
    segOf.current = base;
    setSegments(null); setSelectedSegment(null); setDecomposing(true);
    const t = setTimeout(() => { setSegments(segmentMesh(base)); setDecomposing(false); }, 30);
    return () => clearTimeout(t);
  }, [base]);

  const resetRound = () => { setSelectedSegment(null); setSegmentPrompt(null); setSegmentColoredMesh(null); setSegmentHeightfield(null); setGenStatus("todo"); setView("segments"); };

  const apply = async () => {
    if (!current || !segments || selectedSegment === null || !segmentPrompt || !weights) return;
    setError(null);
    const mask = vertexMask(current, segments, selectedSegment);
    // [tool_3 modify] prepared_mesh + selected_segment + segment_prompt -> segment_colored_mesh
    const colored = colorMesh(withBaseNormals(current), segmentPrompt, mask);
    setSegmentColoredMesh(colored);
    setView("colored");
    setGenStatus("running");
    try {
      // [model generate]~ -> segment_heightfield
      const { heightfield } = await api.heightfield({ texture: segmentPrompt.features, coloredMesh: coloredMeshSummary(colored, mask), weights });
      setSegmentHeightfield(heightfield);
      setGenStatus("done");
      // [tool_1 modify] -> prepared_mesh (next round)
      const next = displaceMesh(colored, heightfield.grid, segmentMagnification, mask);
      onCommit(next, { segment: selectedSegment, texture: segmentPrompt.name, magnification: segmentMagnification, heightfield });
      setTimeout(() => { setSelectedSegment(null); setSegmentPrompt(null); setView("segments"); }, 0);
    } catch (e) {
      setGenStatus("error");
      setError((e as Error).message);
    }
  };

  const items: ViewItem[] = useMemo(() => {
    if (!current) return [];
    if (view === "colored" && segmentColoredMesh) return [{ geometry: segmentColoredMesh, label: "segment colored mesh", vertexColors: true }];
    if (view === "preview" && segments) return [{ geometry: segmentDisplayGeometry(current, segments, null, 0.18), label: `segment preview — ${rounds.length} segment(s) stylized`, vertexColors: true }];
    if (segments) return [{ geometry: segmentDisplayGeometry(current, segments, selectedSegment), label: selectedSegment === null ? "click a segment to select it" : `segment ${selectedSegment + 1} selected`, vertexColors: true }];
    return [{ geometry: current, label: "prepared mesh" }];
  }, [current, view, segmentColoredMesh, segments, selectedSegment, rounds.length]);

  if (!base) return <div className="empty">Load and prepare a model in tab 2 first — segment stylization works on the prepared mesh.</div>;

  const busy = genStatus === "running";
  return (
    <div className="workspace">
      <aside className="steps">
        <Step n={1} op="[tool_3 decompose]" title="Segment the prepared mesh" status={decomposing ? "running" : segments ? "done" : "todo"}>
          {segments && (
            <div className="seglist">
              {segments.segments.map((sg) => {
                const done = rounds.filter((r) => r.segment === sg.id).length;
                return (
                  <button key={sg.id} disabled={busy} className={`seg ${selectedSegment === sg.id ? "selected" : ""}`} onClick={() => { setSelectedSegment(sg.id); setView("segments"); }}>
                    <span className="swatch" style={{ background: `rgb(${sg.color.map((c) => c * 255).join(",")})` }} />
                    {sg.id + 1} <small>{sg.faceCount.toLocaleString()}f{done ? ` · ✓${done}` : ""}</small>
                  </button>
                );
              })}
            </div>
          )}
        </Step>
        <Step n={2} op="[human select]" title="Select a segment (click on the model)" status={selectedSegment !== null ? "done" : "todo"} />
        <Step n={3} op="[human specify]" title="Texture & magnification for this segment" status={segmentPrompt ? "done" : "todo"}>
          <TexturePicker value={segmentPrompt} onChange={setSegmentPrompt} />
          <MagnificationSlider value={segmentMagnification} onChange={setSegmentMagnification} />
          <button className="primary" disabled={busy || selectedSegment === null || !segmentPrompt || !weights} onClick={apply}>Apply to segment {selectedSegment !== null ? selectedSegment + 1 : ""}</button>
          {!weights && <div className="warn">Train the model first (tab 1).</div>}
        </Step>
        <Step n={4} op="[tool_3 modify]" title="Color segment with texture" status={segmentColoredMesh ? "done" : "todo"} />
        <Step n={5} op="[model generate]~" title="Generate segment heightfield" status={genStatus}>
          {busy && <div className="muted">Generating (≈20–60 s)…</div>}
          {segmentHeightfield && <div className="hf"><HeightfieldImage grid={segmentHeightfield.grid} size={110} /><p>{segmentHeightfield.description}</p></div>}
          {error && <div className="error">{error} <button onClick={apply}>Retry</button></div>}
        </Step>
        <Step n={6} op="[tool_1 modify]" title="Displace segment → updated prepared mesh" status={rounds.length ? "done" : "todo"}>
          {rounds.length > 0 && (
            <ol className="rounds">
              <li><button className="link" onClick={() => { onRevert(0); resetRound(); }}>revert to unstyled</button></li>
              {rounds.map((r, i) => (
                <li key={i}>
                  segment {r.segment + 1}: {r.texture}, {r.magnification.toFixed(1)} mm
                  {i < rounds.length - 1 && <button className="link" onClick={() => { onRevert(i + 1); resetRound(); }}>revert here</button>}
                </li>
              ))}
            </ol>
          )}
          <div className="muted">Select another segment to continue.</div>
        </Step>
        <h4 className="subhead">Preview &amp; export</h4>
        <Step n={7} op="[tool_1 translate]" title="Preview the segment-stylized model" status={view === "preview" ? "done" : "todo"}>
          <div className="row">
            <button className={view === "segments" ? "selected" : ""} onClick={() => setView("segments")}>segments</button>
            <button className={view === "preview" ? "selected" : ""} onClick={() => setView("preview")}>preview</button>
          </div>
        </Step>
        <Step n={8} op="[tool_1 execute]" title="Export for printing" status="todo">
          <button disabled={!rounds.length} onClick={() => exportStl(current!, `${meshName.replace(/\.[^.]+$/, "")}-segments-stylized.stl`)}>⬇ Export STL</button>
        </Step>
      </aside>
      <main className="view">
        <MeshViewer items={items} height="calc(100vh - 82px)" onPickFace={view === "segments" && segments && !busy ? (f) => setSelectedSegment(segments.faceSegment[f]) : undefined} />
      </main>
    </div>
  );
}
