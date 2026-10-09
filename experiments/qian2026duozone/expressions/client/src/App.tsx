import { useEffect, useMemo, useRef, useState } from "react";
import { APPS, APP_BY_ID, DEFAULT_CONSTRAINTS, ZONE_TEMPLATES } from "../../shared/catalog";
import { composeAssignmentPrompt, computeCostMatrix, executeAssignments, templatesToZones } from "../../shared/optimizer";
import { applyDecisions, avoidOcclusions, detectOverlaps, newWindowId, snapWindowToZone, zonesToWorkspace } from "../../shared/windowManager";
import type { AppDecisions, InteractionLog, LayoutConstraints, WindowRect, Workspace, Zone } from "../../shared/types";
import { api } from "./api";
import { DecisionList, PipelineState, PipelineView, emptyPipeline } from "./components/AssistantPanel";
import { ConstraintsEditor } from "./components/ConstraintsEditor";
import { GoalInput } from "./components/GoalInput";
import { Screen } from "./components/Screen";
import { TemplateGallery } from "./components/TemplateGallery";

type Mode = "assistant" | "arrange" | "occlusion";
const byIds = (ids: string[]) => ids.map((id) => ZONE_TEMPLATES.find((t) => t.id === id)!).filter(Boolean);

export default function App() {
  const [mode, setMode] = useState<Mode>("assistant");

  // ── Process 1/2 shared state ─────────────────────────────────────────
  const [goal, setGoal] = useState(""); // goal_1
  const [logs, setLogs] = useState<InteractionLog[]>([]); // interaction_logs_1
  const [constraints, setConstraints] = useState<LayoutConstraints>(DEFAULT_CONSTRAINTS); // layout_constraints_1
  const [recTemplates, setRecTemplates] = useState<string[]>(["priority"]); // selected_recommendation_templates_1
  const [recZones, setRecZones] = useState<Zone[]>(() => templatesToZones(byIds(["priority"]), "r")); // recommendation_zones_1
  const [pipeline, setPipeline] = useState<PipelineState>(emptyPipeline);
  const [suggestedV1, setSuggestedV1] = useState<Workspace | null>(null); // suggested_workspace_1
  const [suggested, setSuggested] = useState<Workspace | null>(null); // suggested_workspace_2 after human modify (P3)
  const [decisions, setDecisions] = useState<AppDecisions>({}); // app_decisions
  const runId = useRef(0);

  // ── Live workspace (confirmed_workspace → windows) ───────────────────
  const [windows, setWindows] = useState<WindowRect[]>([]); // windows_1 / windows_2
  const openedAt = useRef<Record<string, number>>({});

  // ── Process 4/5 ──────────────────────────────────────────────────────
  const [arrTemplates, setArrTemplates] = useState<string[]>(["halves"]); // selected_arrangement_templates_1
  const [arrZones, setArrZones] = useState<Zone[]>(() => templatesToZones(byIds(["halves"]), "a")); // arrangement_zones_1
  const [editZones, setEditZones] = useState(false);
  const [occlusions, setOcclusions] = useState<Zone[]>([]); // occlusion_zones_1
  const [beforeResolve, setBeforeResolve] = useState<{ zones: Zone[]; windows: WindowRect[] } | null>(null);

  useEffect(() => { api.logs().then(setLogs).catch(() => setLogs([])); }, []);

  const log = (entries: Omit<InteractionLog, "timestamp">[]) => {
    api.log(entries.map((e) => ({ ...e, goal: e.goal ?? (goal || undefined) })));
    setLogs((l) => [...l, ...entries.map((e) => ({ ...e, timestamp: new Date().toISOString() }))]);
  };

  // ── P2 human select → human specify: templates become editable zones ──
  const chooseRecTemplates = (ids: string[]) => { setRecTemplates(ids); setRecZones(templatesToZones(byIds(ids), "r")); };
  const recZoneNames = useMemo(() => Object.fromEntries(recZones.map((z, i) => [z.id, `Zone ${i + 1}`])), [recZones]);

  // ── P2 automated chain: model select → tool_3 evaluate → compose → model assign → execute → tool_1 translate
  const runRecommendation = async () => {
    const id = ++runId.current;
    const live = () => id === runId.current;
    setSuggested(null); setSuggestedV1(null); setDecisions({});
    let st: PipelineState = { ...emptyPipeline, stage: "select" };
    const upd = (patch: Partial<PipelineState>) => { st = { ...st, ...patch }; if (live()) setPipeline(st); };
    upd({});
    try {
      const recommendations = await api.recommendApps(goal, recZones, constraints); // [model select]
      if (!live()) return;
      upd({ recommendations, stage: "evaluate" });
      const costMatrix = computeCostMatrix(recommendations, recZones, constraints, logs); // [tool_3 evaluate]
      upd({ costMatrix, stage: "compose" });
      const assignmentPrompt = composeAssignmentPrompt(goal, recZones, constraints, recommendations, costMatrix); // [tool_3 compose]
      upd({ assignmentPrompt, stage: "assign" });
      const assignments = await api.assign(assignmentPrompt, recZones, recommendations); // [model assign]
      if (!live()) return;
      upd({ assignments, stage: "execute" });
      const { optimizedZones, dropped } = executeAssignments(assignments, recZones, recommendations, constraints.gap); // [tool_3 execute]
      if (optimizedZones.length === 0) throw new Error("No valid assignments were produced — try regenerating.");
      upd({ optimizedZones, dropped, stage: "translate" });
      const ws = zonesToWorkspace(optimizedZones); // [tool_1 translate]
      setSuggestedV1(ws); setSuggested(ws);
      upd({ stage: "review" });
    } catch (e) {
      upd({ stage: "error", error: (e as Error).message });
    }
  };

  // ── P2/P3 human select → tool_1 modify ───────────────────────────────
  const decide = (appId: string, d: "accept" | "reject") => setDecisions((x) => ({ ...x, [appId]: d }));
  const suggestedApps = suggested?.windows.map((w) => w.appId) ?? [];
  const allDecided = suggestedApps.length > 0 && suggestedApps.every((a) => decisions[a]);
  const modified = suggested !== suggestedV1;
  const confirm = () => {
    if (!suggested) return;
    const confirmed = applyDecisions(suggested, decisions); // confirmed_workspace
    const now = Date.now();
    confirmed.windows.forEach((w) => (openedAt.current[w.id] = now));
    setWindows(confirmed.windows);
    log(suggestedApps.map((a) => ({ appId: a, action: decisions[a] === "reject" ? "reject" : "accept" })));
    setPipeline((p) => ({ ...p, stage: "done" }));
    setSuggested(null); setSuggestedV1(null);
  };

  // ── Live window ops (logged) ─────────────────────────────────────────
  const openApp = (appId: string) => {
    const n = windows.length;
    const w: WindowRect = { id: newWindowId(), appId, x: 0.05 + (n % 6) * 0.04, y: 0.05 + (n % 6) * 0.05, w: 0.4, h: 0.45, z: Math.max(0, ...windows.map((q) => q.z)) + 1, status: "live" };
    openedAt.current[w.id] = Date.now();
    setWindows([...windows, w]);
    log([{ appId, action: "open" }]);
  };
  const focusWindow = (id: string) => {
    const top = Math.max(0, ...windows.map((q) => q.z));
    const w = windows.find((q) => q.id === id);
    if (!w || w.z === top) return;
    setWindows(windows.map((q) => (q.id === id ? { ...q, z: top + 1 } : q)));
    log([{ appId: w.appId, action: "focus" }]);
  };
  const closeWindow = (id: string) => {
    const w = windows.find((q) => q.id === id);
    if (!w) return;
    setWindows(windows.filter((q) => q.id !== id));
    log([{ appId: w.appId, action: "close", durationSec: Math.round((Date.now() - (openedAt.current[id] ?? Date.now())) / 1000) }]);
  };

  // ── P4: select templates → specify zones → spatial_edit → tool_1 modify (loop) ──
  const chooseArrTemplates = (ids: string[]) => { setArrTemplates(ids); setArrZones(templatesToZones(byIds(ids), "a")); };
  const onSpatialEdit = (windowId: string, dropX: number, dropY: number) => {
    setWindows((ws) => snapWindowToZone(ws, arrZones, { windowId, dropX, dropY }, constraints.gap));
    const w = windows.find((q) => q.id === windowId);
    if (w) log([{ appId: w.appId, action: "move" }]);
  };

  // ── P5: occlusion zones → tool_1 evaluate (live) → tool_1 modify ─────
  const overlapWarning = useMemo(() => detectOverlaps(arrZones, windows, occlusions), [arrZones, windows, occlusions]);
  const resolve = () => {
    setBeforeResolve({ zones: arrZones, windows });
    const r = avoidOcclusions(arrZones, windows, occlusions);
    setArrZones(r.zones); // arrangement_zones_2
    setWindows(r.windows); // windows_2
  };

  // ── Screen props per mode ────────────────────────────────────────────
  const reviewing = mode === "assistant" && !!suggested;
  const screen =
    mode === "assistant" ? (
      reviewing ? (
        <Screen
          windows={suggested!.windows}
          onWindowsChange={(ws) => setSuggested({ windows: ws })} // P3 human modify
          decisions={decisions}
          onDecide={decide}
        />
      ) : pipeline.stage === "done" ? (
        <Screen windows={windows} onWindowsChange={setWindows} onWindowFocus={focusWindow} onWindowClose={closeWindow} />
      ) : (
        <Screen windows={[]} zones={recZones} zoneStyle="recommendation" onZonesChange={pipeline.stage === "setup" || pipeline.stage === "error" ? setRecZones : undefined} zoneLabels={recZoneNames} />
      )
    ) : mode === "arrange" ? (
      <Screen
        windows={windows}
        zones={arrZones}
        zoneStyle="arrangement"
        onZonesChange={editZones ? setArrZones : undefined}
        onWindowsChange={editZones ? undefined : setWindows}
        onWindowDrop={editZones ? undefined : onSpatialEdit}
        onWindowFocus={focusWindow}
        onWindowClose={closeWindow}
      />
    ) : (
      <Screen windows={windows} zones={arrZones} occlusions={occlusions} onOcclusionsChange={setOcclusions} drawOcclusions warning={overlapWarning} />
    );

  return (
    <div className={`app mode-${mode} ${editZones && mode === "arrange" ? "editing-zones" : ""}`}>
      <header>
        <h1>System X <small>workspace layout assistant</small></h1>
        <nav>
          {([["assistant", "① Recommend workspace"], ["arrange", "② Arrange windows"], ["occlusion", "③ Keep-clear zones"]] as const).map(([m, label]) => (
            <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{label}</button>
          ))}
        </nav>
      </header>

      <main>
        <section className="stage">
          {screen}
          <div className="dock">
            {APPS.map((a) => (
              <button key={a.id} title={`Open ${a.name}`} style={{ ["--app" as string]: a.color }} onClick={() => openApp(a.id)} disabled={mode === "assistant" && pipeline.stage !== "done"}>
                {a.name.slice(0, 2)}
              </button>
            ))}
          </div>
        </section>

        <aside>
          {mode === "assistant" && (
            <>
              <h2>1 · Goal</h2>
              <GoalInput goal={goal} onGoal={setGoal} />

              <h2>2 · Zone templates</h2>
              <p className="hint">Pick one or more layouts; several are combined side by side. Then drag/resize/remove zones on the screen.</p>
              <TemplateGallery selected={recTemplates} onChange={chooseRecTemplates} />

              <details>
                <summary>Layout constraints</summary>
                <ConstraintsEditor value={constraints} onChange={setConstraints} />
              </details>
              <details>
                <summary>Interaction history ({logs.length})</summary>
                <ul className="logs">
                  {[...logs].reverse().slice(0, 60).map((l, i) => (
                    <li key={i}><time>{new Date(l.timestamp).toLocaleString()}</time> {l.action} <b>{APP_BY_ID[l.appId]?.name ?? l.appId}</b>{l.goal ? ` — “${l.goal}”` : ""}</li>
                  ))}
                </ul>
                <button className="link" onClick={() => api.resetLogs().then(setLogs)}>Reset to sample history</button>
              </details>

              <div className="actions">
                <button
                  className="primary"
                  disabled={!goal.trim() || recZones.length === 0 || ["select", "evaluate", "compose", "assign", "execute", "translate"].includes(pipeline.stage)}
                  onClick={runRecommendation}
                >
                  {pipeline.stage === "setup" ? "Recommend workspace" : "Regenerate"}
                </button>
                {pipeline.stage !== "setup" && (
                  <button onClick={() => { runId.current++; setPipeline(emptyPipeline); setSuggested(null); setSuggestedV1(null); }}>Edit zones</button>
                )}
              </div>

              {pipeline.stage !== "setup" && <PipelineView p={pipeline} zoneNames={recZoneNames} />}

              {reviewing && (
                <>
                  <h2>3 · Review suggestion</h2>
                  <p className="hint">Drag or resize windows on the screen to adjust, then keep or drop each app.</p>
                  <DecisionList appIds={suggestedApps} decisions={decisions} onDecide={decide} />
                  <div className="actions">
                    <button onClick={() => setDecisions(Object.fromEntries(suggestedApps.map((a) => [a, "accept"])))}>Keep all</button>
                    {modified && <button onClick={() => setSuggested(suggestedV1)}>Reset to suggestion</button>}
                    <button className="primary" disabled={!allDecided} onClick={confirm}>Apply workspace</button>
                  </div>
                </>
              )}

              {pipeline.stage === "done" && (
                <div className="done">
                  <p>✓ Workspace applied. Open more apps from the dock, or continue in <button className="link" onClick={() => setMode("arrange")}>Arrange windows</button>.</p>
                </div>
              )}
            </>
          )}

          {mode === "arrange" && (
            <>
              <h2>Arrangement templates</h2>
              <TemplateGallery selected={arrTemplates} onChange={chooseArrTemplates} />
              <div className="toggle">
                <button className={!editZones ? "on" : ""} onClick={() => setEditZones(false)}>Snap windows</button>
                <button className={editZones ? "on" : ""} onClick={() => setEditZones(true)}>Edit zones</button>
              </div>
              <p className="hint">
                {editZones
                  ? "Drag zones to move them, use the corner handle to resize, × to remove."
                  : "Drag a window by its title bar and drop it on a zone — it snaps to fill the zone. Repeat for each window."}
              </p>
              {windows.length === 0 && <p className="hint">No windows yet — open apps from the dock below the screen.</p>}
            </>
          )}

          {mode === "occlusion" && (
            <>
              <h2>Keep-clear zones</h2>
              <p className="hint">Draw rectangles on the screen for areas that must stay visible (e.g. a webcam view, a sticky note, a physical obstruction). Overlaps with zones and windows are highlighted.</p>
              {occlusions.length === 0 ? (
                <p className="hint">No keep-clear zones yet.</p>
              ) : overlapWarning.regions.length > 0 ? (
                <div className="warning">⚠ {overlapWarning.regions.filter((r) => r.kind === "window").length} window and {overlapWarning.regions.filter((r) => r.kind === "zone").length} zone overlap(s)</div>
              ) : (
                <div className="ok">✓ Nothing overlaps the keep-clear zones.</div>
              )}
              <div className="actions">
                <button className="primary" disabled={overlapWarning.regions.length === 0} onClick={resolve}>Resolve overlaps</button>
                {beforeResolve && (
                  <button onClick={() => { setArrZones(beforeResolve.zones); setWindows(beforeResolve.windows); setBeforeResolve(null); }}>Undo</button>
                )}
                {occlusions.length > 0 && <button onClick={() => setOcclusions([])}>Clear all</button>}
              </div>
            </>
          )}
        </aside>
      </main>
    </div>
  );
}
