import { useCallback, useEffect, useState } from "react";
import type { SceneGraph } from "../../shared/types";
import { api, type AppState } from "./api";
import { ScanView } from "./components/ScanView";
import { AuthorView } from "./components/AuthorView";

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [mode, setMode] = useState<"scan" | "author">("scan");
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
    } catch (e) {
      setErr(String(e));
    }
  }, []);
  useEffect(() => {
    api.state().then((s) => { setState(s); if (s.sceneGraph) setMode("author"); }).catch((e) => setErr(String(e)));
  }, []);
  const setGraph = (g: SceneGraph) => setState((s) => (s ? { ...s, sceneGraph: g, versions: s.versions + 1 } : s));

  if (err) return <div className="err pad">Cannot reach the server: {err}</div>;
  if (!state) return <div className="pad muted">Loading…</div>;
  const ready = !!state.sceneGraph;
  return (
    <div className="app">
      <header>
        <b className="logo">System X</b>
        <span className="muted">in-situ AR authoring</span>
        <nav className="seg">
          <button className={mode === "scan" ? "sel" : ""} onClick={() => setMode("scan")}>1 · Scan</button>
          <button className={mode === "author" ? "sel" : ""} disabled={!ready} onClick={() => setMode("author")} title={ready ? "" : "Scan the place first"}>2 · Author in AR</button>
        </nav>
        <span className="grow" />
        {ready && <span className="muted small">scene_graph v{state.sceneGraph!.version}</span>}
        <button className="link" onClick={async () => { if (confirm("Delete the scan, scene graph, ideas and generated assets?")) { await api.reset(); await refresh(); setMode("scan"); } }}>Reset</button>
      </header>
      {mode === "scan" || !ready ? (
        <ScanView graph={state.sceneGraph} onDone={async () => { await refresh(); }} />
      ) : (
        <AuthorView state={state} refresh={refresh} setGraph={setGraph} />
      )}
    </div>
  );
}
