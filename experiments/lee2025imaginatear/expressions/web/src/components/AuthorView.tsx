// AR authoring workspace: ar_scene view + localisation (process 2), ideas (3–6), preset placement (7),
// voice commands (8–14) and direct manipulation (15–16).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Mesh, Pose, SceneGraph, Vec3 } from "../../../shared/types";
import { api, type AppState } from "../api";
import type { ScanArtifacts } from "../scanTypes";
import { ARViewport, type CloudColoring, type Ghost } from "../arViewport";
import { Localizer, applyYawT, type YawTransform } from "../tool7_localize";
import { runCommand, type Run } from "../processes";
import { VoiceInput } from "./VoiceInput";
import { MeshPreview } from "./MeshPreview";
import { SceneGraphView } from "./SceneGraphView";
import { IdeasPanel } from "./IdeasPanel";

type Tab = "commands" | "ideas" | "library" | "graph" | "inspector";

export function AuthorView(props: { state: AppState; refresh: () => void; setGraph: (g: SceneGraph) => void }) {
  const { state } = props;
  const graph = state.sceneGraph!;
  const host = useRef<HTMLDivElement>(null);
  const vp = useRef<ARViewport | null>(null);
  const [scan, setScan] = useState<ScanArtifacts | null>(null);
  const [presets, setPresets] = useState<Mesh[]>([]);
  const [tab, setTab] = useState<Tab>("commands");
  const [view, setView] = useState<"ar" | "map">("ar");
  const [coloring, setColoring] = useState<CloudColoring>("off");
  const [showLabels, setShowLabels] = useState(false);

  // process 2 state
  const [userPose, setUserPose] = useState<Pose | null>(null);
  const [locInfo, setLocInfo] = useState<string>("not localised");
  const [localizing, setLocalizing] = useState(false);
  const localizer = useRef<Localizer | null>(null);
  const lastLocAt = useRef<Vec3 | null>(null);

  // process 7 state
  const [selectedModel, setSelectedModel] = useState<Mesh | null>(null);
  const [manualPlacement, setManualPlacement] = useState<{ position: Vec3 | null; yawDeg: number; scale: number }>({ position: null, yawDeg: 0, scale: 1 });

  // process 15/16 state
  const [selectedObject, setSelectedObject] = useState<string | null>(null);

  // processes 8–14
  const [runs, setRuns] = useState<Run[]>([]);
  const [letMeChoose, setLetMeChoose] = useState(false);
  const [activeOption, setActiveOption] = useState(0);
  const [, force] = useState(0);
  const graphRef = useRef(graph);
  graphRef.current = graph;

  const meshes = useMemo(() => new Map<string, Mesh>([...presets, ...state.generatedMeshes].map((m) => [m.id, m])), [presets, state.generatedMeshes]);
  const meshesRef = useRef(meshes);
  meshesRef.current = meshes;

  // ---------- viewport lifecycle ----------
  useEffect(() => {
    const v = new ARViewport(host.current!);
    vp.current = v;
    // tool_8 execute → preset_models_1 (also needed to render placed presets)
    api.tool8Execute().then(setPresets);
    api.scan().then((s) => {
      setScan(s);
      if (s) {
        localizer.current = new Localizer(s.pointCloud, s.frames.map((f) => f.pose));
        setTimeout(() => localize(), 300);
      }
    });
    return () => v.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- process 2: tool_7 match ----------
  const localize = useCallback(() => {
    const v = vp.current, L = localizer.current;
    if (!v || !L) return;
    setLocalizing(true);
    setTimeout(() => {
      const dev = v.devicePose();
      const frame = v.cameraFrame(); // camera_frames_1
      const prior = v.estimate ? (() => { const r = applyYawT(v.estimate!, dev.position, dev.yawDeg); return { position: r.p, yawDeg: r.yawDeg }; })() : null;
      const t0 = performance.now();
      const { pose } = L.localize(frame, dev.position[1], dev.pitchDeg, prior);
      // E: map-from-device
      const yawE = pose.yawDeg - dev.yawDeg;
      const a = (yawE * Math.PI) / 180;
      const rx = Math.cos(a) * dev.position[0] + Math.sin(a) * dev.position[2];
      const rz = -Math.sin(a) * dev.position[0] + Math.cos(a) * dev.position[2];
      const E: YawTransform = { yawDeg: yawE, t: [pose.position[0] - rx, pose.position[2] - rz] };
      v.setEstimate(E);
      setUserPose(pose);
      lastLocAt.current = v.truePose().position;
      const truth = v.truePose();
      const posErr = Math.hypot(truth.position[0] - pose.position[0], truth.position[2] - pose.position[2]);
      const yawErr = Math.abs(((((truth.yawDeg - pose.yawDeg) % 360) + 540) % 360) - 180);
      setLocInfo(`localised in ${(performance.now() - t0).toFixed(0)} ms · sim. error ${posErr.toFixed(2)} m / ${yawErr.toFixed(1)}°`);
      setLocalizing(false);
    }, 20);
  }, []);

  // keep user_pose updated from device tracking; relocalise after moving far
  useEffect(() => {
    const v = vp.current;
    if (!v) return;
    let pending = false;
    v.onMove = () => {
      if (pending || !v.estimate) return;
      pending = true;
      setTimeout(() => {
        pending = false;
        const dev = v.devicePose();
        const r = applyYawT(v.estimate!, dev.position, dev.yawDeg);
        setUserPose({ position: r.p, yawDeg: r.yawDeg });
        const t = v.truePose().position;
        if (lastLocAt.current && Math.hypot(t[0] - lastLocAt.current[0], t[2] - lastLocAt.current[2]) > 3) localize();
      }, 200);
    };
  }, [localize]);

  // ---------- sync viewport with state ----------
  const activeRun = runs.find((r) => r.choice);
  const choice = activeRun?.choice;

  useEffect(() => { vp.current?.setVirtual(graph, meshes); }, [graph, meshes]);
  useEffect(() => { vp.current?.setView(view); vp.current?.setUserPose(view === "map" ? userPose : null); }, [view, userPose]);
  useEffect(() => { vp.current?.setOverlay(scan?.pointCloud ?? null, graph, coloring, showLabels); }, [scan, graph, coloring, showLabels]);
  useEffect(() => {
    const v = vp.current;
    if (!v) return;
    const ghosts: Ghost[] = [];
    if (choice && (choice.kind === "placement" || choice.kind === "pose")) {
      choice.options.forEach((o, i) => {
        const m = choice.kind === "placement" ? choice.previewMesh : meshes.get(graph.nodes.find((n) => n.id === o.objectId)?.meshId ?? "");
        if (m && o.placement) ghosts.push({ key: o.key, mesh: m, position: o.placement.position, yawDeg: o.placement.yawDeg, scale: o.placement.scale, label: String(i + 1), active: i === activeOption });
      });
    }
    if (selectedModel && manualPlacement.position) ghosts.push({ key: "manual", mesh: selectedModel, position: manualPlacement.position, yawDeg: manualPlacement.yawDeg, scale: manualPlacement.scale, label: selectedModel.name, active: true });
    v.setGhosts(ghosts);
    v.setPlaceMarker(selectedModel ? manualPlacement.position : null);
    const hl: { id: string; color: string }[] = [];
    if (selectedObject) hl.push({ id: selectedObject, color: "#ffffff" });
    if (choice?.kind === "removal") choice.options.forEach((o, i) => hl.push({ id: o.objectId!, color: i === activeOption ? "#ff3030" : "#ff9090" }));
    if (choice?.kind === "pose") choice.options.forEach((o) => hl.push({ id: o.objectId!, color: "#5aa0ff" }));
    v.setHighlights(graph, hl);
  }, [choice, activeOption, meshes, graph, selectedModel, manualPlacement, selectedObject]);

  useEffect(() => { setActiveOption(0); }, [choice]);

  // clicks in the AR view
  useEffect(() => {
    const v = vp.current;
    if (!v) return;
    v.placing = !!selectedModel;
    // process 15/16: human select on the ar_scene
    v.onClickVirtual = (id) => { setSelectedObject(id); setTab("inspector"); };
    // process 7: human specify → manual_placement_1
    v.onClickSurface = (p) => setManualPlacement((m) => ({ ...m, position: p }));
  }, [selectedModel]);

  // ---------- processes 8–14 ----------
  const submitCommand = (text: string, spoken: boolean) => {
    const run: Run = { id: crypto.randomUUID(), request: text, process: null, title: "Interpreting…", steps: [] };
    setRuns((r) => [run, ...r]);
    setTab("commands");
    runCommand(
      {
        run,
        update: () => { setRuns((r) => [...r]); force((x) => x + 1); },
        graph: () => graphRef.current,
        setGraph: props.setGraph,
        meshById: (id) => meshesRef.current.get(id),
        addGeneratedMesh: () => props.refresh(),
      },
      text, spoken, letMeChoose, userPose,
    );
  };
  const busy = runs.some((r) => !r.done);

  // ---------- process 7: tool_9 execute ----------
  const placeManual = async () => {
    if (!selectedModel || !manualPlacement.position) return;
    const { sceneGraph } = await api.tool9Execute({ type: "add", meshId: selectedModel.id, placement: { position: manualPlacement.position, yawDeg: manualPlacement.yawDeg, scale: manualPlacement.scale } });
    props.setGraph(sceneGraph);
    setSelectedModel(null);
    setManualPlacement({ position: null, yawDeg: 0, scale: 1 });
  };

  const virtualCount = graph.nodes.filter((n) => n.kind === "virtual").length;

  return (
    <div className="author">
      <div className="viewport-wrap">
        <div ref={host} className="viewport" />
        <div className="hud top">
          <div className="seg">
            <button className={view === "ar" ? "sel" : ""} onClick={() => setView("ar")}>AR view</button>
            <button className={view === "map" ? "sel" : ""} onClick={() => setView("map")}>Map view</button>
          </div>
          <label>Point cloud <select value={coloring} onChange={(e) => setColoring(e.target.value as CloudColoring)}>
            <option value="off">off</option><option value="rgb">rgb</option><option value="label">label</option><option value="instance">instance</option>
          </select></label>
          <label><input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} /> scene-graph labels</label>
          <span className="grow" />
          <span className={`loc ${userPose ? "ok" : ""}`}>📍 {localizing ? "localising…" : locInfo}</span>
          <button onClick={localize} disabled={localizing || !scan}>Relocalise</button>
        </div>
        <div className="hud bottom-left muted small">
          {view === "ar" ? "Click the view, then WASD / arrows to walk · drag to look · click a virtual object to select it" : "Drag to orbit · scroll to zoom"}
          {selectedModel && <div className="placing">Placing <b>{selectedModel.name}</b>: click a surface to put it there</div>}
        </div>
      </div>

      <aside className="side">
        <nav className="tabs">
          {(["commands", "ideas", "library", "graph", "inspector"] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? "sel" : ""} onClick={() => setTab(t)}>{{ commands: "Commands", ideas: "Ideas", library: "Library", graph: "Scene graph", inspector: "Inspector" }[t]}</button>
          ))}
        </nav>

        {tab === "commands" && (
          <div className="panel">
            {!runs.length && (
              <div className="muted">
                Speak or type a command, e.g. <i>“create a giant red mushroom next to the fountain”</i>, <i>“put another bench near the tree”</i>,
                <i> “make the mushroom twice as big”</i>, <i>“remove the mushroom”</i>. Turn on <b>Let me choose</b> to pick between generated options.
              </div>
            )}
            {runs.map((r) => <RunCard key={r.id} run={r} activeOption={r.choice ? activeOption : -1} setActiveOption={setActiveOption} />)}
          </div>
        )}
        {tab === "ideas" && <IdeasPanel state={state} refresh={props.refresh} />}
        {tab === "library" && (
          <div className="panel">
            <h3>Preset models <span className="muted small">(tool_8 execute)</span></h3>
            <div className="gallery">
              {presets.map((m) => (
                <div key={m.id} className={`tile ${selectedModel?.id === m.id ? "sel" : ""}`} onClick={() => { setSelectedModel(m); setManualPlacement({ position: null, yawDeg: 0, scale: 1 }); }}>
                  <MeshPreview mesh={m} size={96} />
                  <div>{m.name}</div>
                </div>
              ))}
            </div>
            {selectedModel && (
              <div className="placement-form">
                <b>Place {selectedModel.name}</b>
                <div className="muted small">{manualPlacement.position ? `at (${manualPlacement.position.map((v) => v.toFixed(2)).join(", ")})` : "Click a surface in the AR or map view."}</div>
                <label>Rotation {manualPlacement.yawDeg.toFixed(0)}°<input type="range" min={-180} max={180} value={manualPlacement.yawDeg} onChange={(e) => setManualPlacement((m) => ({ ...m, yawDeg: +e.target.value }))} /></label>
                <label>Scale ×{manualPlacement.scale.toFixed(2)}<input type="range" min={0.25} max={4} step={0.05} value={manualPlacement.scale} onChange={(e) => setManualPlacement((m) => ({ ...m, scale: +e.target.value }))} /></label>
                <div className="row">
                  <button className="primary" disabled={!manualPlacement.position || !userPose} onClick={placeManual}>Place here</button>
                  <button onClick={() => { setSelectedModel(null); setManualPlacement({ position: null, yawDeg: 0, scale: 1 }); }}>Cancel</button>
                </div>
              </div>
            )}
            {state.generatedMeshes.length > 0 && (
              <>
                <h3>Generated assets</h3>
                <div className="muted small">Reuse by voice, e.g. “put another {state.generatedMeshes[0].name.toLowerCase()} by the bench”.</div>
                <div className="gallery">
                  {state.generatedMeshes.map((m) => <div key={m.id} className="tile static"><MeshPreview mesh={m} size={96} /><div>{m.name}</div></div>)}
                </div>
              </>
            )}
          </div>
        )}
        {tab === "graph" && (
          <div className="panel">
            <SceneGraphView graph={graph} selected={selectedObject} userPose={userPose} onSelect={(id) => { if (graph.nodes.find((n) => n.id === id)?.kind === "virtual") { setSelectedObject(id); setTab("inspector"); } }} />
            <details>
              <summary>Nodes & relations</summary>
              <ul className="small">
                {graph.nodes.map((n) => <li key={n.id}><b>{n.id}</b> <span className="muted">{n.kind}{n.hidden ? " (hidden)" : ""} · centre ({n.centroid.map((v) => v.toFixed(1)).join(", ")})</span></li>)}
              </ul>
              <ul className="small">{graph.edges.map((e, i) => <li key={i}>{e.from} <i>{e.relation}</i> {e.to}</li>)}</ul>
            </details>
          </div>
        )}
        {tab === "inspector" && (
          <Inspector graph={graph} nodeId={selectedObject} onClose={() => setSelectedObject(null)} setGraph={props.setGraph} virtualCount={virtualCount} />
        )}
      </aside>

      <footer className="command-bar">
        {state.selectedIdea && <span className="pinned-small" title="Selected idea">📌 {state.selectedIdea}</span>}
        <VoiceInput placeholder={userPose ? "Speak or type a command: create / reuse / edit / remove…" : "Waiting for localisation…"} busy={busy || !userPose} onSubmit={submitCommand} />
        <label className="toggle"><input type="checkbox" checked={letMeChoose} onChange={(e) => setLetMeChoose(e.target.checked)} /> Let me choose</label>
      </footer>
    </div>
  );
}

function RunCard({ run, activeOption, setActiveOption }: { run: Run; activeOption: number; setActiveOption: (i: number) => void }) {
  return (
    <div className={`run ${run.done ? "done" : ""} ${run.error ? "failed" : ""}`}>
      <div className="run-head"><b>{run.title}</b>{run.process && <span className="badge">process {run.process}</span>}</div>
      <ol className="steps">
        {run.steps.map((s, i) => (
          <li key={i} className={s.status}>
            <code>{s.name}</code> {s.label} {s.status === "running" && <span className="spinner" />}
            {s.view?.kind === "text" && <div className="out">{s.view.text}</div>}
            {s.view?.kind === "plan" && (
              <div className="out plan">
                <span className="badge">{s.view.plan.intent}</span> {s.view.plan.summary}
                {s.view.plan.placementHint && <div className="muted small">where: {s.view.plan.placementHint}</div>}
              </div>
            )}
            {s.view?.kind === "svgs" && <div className="svgs">{s.view.svgs.map((svg, k) => <img key={k} src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} />)}</div>}
            {s.view?.kind === "meshes" && <div className="svgs">{s.view.meshes.map((m) => <MeshPreview key={m.id} mesh={m} size={96} />)}</div>}
          </li>
        ))}
      </ol>
      {run.choice && (
        <div className="choice">
          <div><b>{run.choice.prompt}</b></div>
          <div className={run.choice.kind === "mesh" ? "gallery" : "options"}>
            {run.choice.options.map((o, i) => (
              <div key={o.key} className={`${run.choice!.kind === "mesh" ? "tile" : "option"} ${i === activeOption ? "sel" : ""}`} onMouseEnter={() => setActiveOption(i)} onClick={() => setActiveOption(i)}>
                {o.mesh && <MeshPreview mesh={o.mesh} size={96} />}
                <div>{o.label}</div>
                {o.detail && <div className="muted small">{o.detail}</div>}
              </div>
            ))}
          </div>
          <div className="row">
            <button className="primary" onClick={() => run.choice!.resolve(Math.max(0, activeOption))}>Use {run.choice.options[Math.max(0, activeOption)]?.label}</button>
            <button onClick={() => run.choice!.cancel()}>Cancel</button>
          </div>
        </div>
      )}
      {run.error && <div className="err">{run.error}</div>}
    </div>
  );
}

// Processes 15 & 16: human select (click) → human specify (pose_settings_1 / remove_instruction_1) → tool_9 execute
function Inspector(props: { graph: SceneGraph; nodeId: string | null; onClose: () => void; setGraph: (g: SceneGraph) => void; virtualCount: number }) {
  const node = props.graph.nodes.find((n) => n.id === props.nodeId && n.kind === "virtual");
  const [form, setForm] = useState({ x: 0, y: 0, z: 0, yawDeg: 0, scale: 1, visible: true });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (node) setForm({ x: node.position![0], y: node.position![1], z: node.position![2], yawDeg: node.yawDeg ?? 0, scale: node.scale ?? 1, visible: !node.hidden });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node?.id, props.graph.version]);
  if (!node) return <div className="panel muted">{props.virtualCount ? "Click a virtual object in the view (or a virtual node in the scene graph) to select it." : "No virtual objects placed yet."}</div>;
  const apply = async () => {
    setErr(null);
    try {
      const { sceneGraph } = await api.tool9Execute({ type: "pose", objectId: node.id, position: [form.x, form.y, form.z], yawDeg: form.yawDeg, scale: form.scale, hidden: !form.visible });
      props.setGraph(sceneGraph);
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
  };
  const remove = async (instruction: "delete" | "hide") => {
    setErr(null);
    try {
      const { sceneGraph } = await api.tool9Execute({ type: "remove", nodeIds: [node.id], instruction });
      props.setGraph(sceneGraph);
      if (instruction === "delete") props.onClose();
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
  };
  const num = (k: "x" | "y" | "z" | "yawDeg" | "scale", step: number, min?: number, max?: number) => (
    <label>{k}<input type="number" step={step} min={min} max={max} value={+form[k].toFixed(3)} onChange={(e) => setForm({ ...form, [k]: +e.target.value })} /></label>
  );
  return (
    <div className="panel">
      <h3>{node.id}{node.hidden && <span className="badge">hidden</span>}</h3>
      <div className="pose-form">
        {num("x", 0.1)}{num("y", 0.05)}{num("z", 0.1)}
        <label>yaw {form.yawDeg.toFixed(0)}°<input type="range" min={-180} max={180} value={form.yawDeg} onChange={(e) => setForm({ ...form, yawDeg: +e.target.value })} /></label>
        <label>scale ×{form.scale.toFixed(2)}<input type="range" min={0.1} max={5} step={0.05} value={form.scale} onChange={(e) => setForm({ ...form, scale: +e.target.value })} /></label>
        <label><input type="checkbox" checked={form.visible} onChange={(e) => setForm({ ...form, visible: e.target.checked })} /> visible</label>
      </div>
      <div className="row"><button className="primary" onClick={apply}>Apply pose</button><button onClick={props.onClose}>Deselect</button></div>
      <h3>Remove</h3>
      <div className="row">
        <button className="danger" onClick={() => remove("delete")}>Delete</button>
        <button onClick={() => remove("hide")} disabled={node.hidden}>Hide</button>
      </div>
      {err && <div className="err">{err}</div>}
    </div>
  );
}
