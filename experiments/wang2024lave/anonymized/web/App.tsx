import { useCallback, useEffect, useState } from "react";
import { getState, uploadVideos, type AppState } from "./api";
import Gallery from "./Gallery";
import Timeline from "./Timeline";
import TrimPanel from "./TrimPanel";
import ChatPanel from "./ChatPanel";
import ExportBar from "./ExportBar";

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedClip, setSelectedClip] = useState<number | null>(null); // r39

  const refresh = useCallback(async () => {
    try { setState(await getState()); } catch { /* server restarting */ }
  }, []);
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [refresh]);

  /** Runs an action, shows its error, and refreshes state afterwards. */
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    await refresh();
  }, [refresh]);

  if (!state) return <div className="loading">Loading…</div>;
  const clip = state.timeline.clips.find((c) => c.clipId === selectedClip) ?? null;

  return (
    <div className="app">
      <header>
        <h1>System X <span>assisted video editor</span></h1>
        <label className="btn primary">
          Upload videos
          <input type="file" accept="video/*" multiple hidden onChange={(e) => {
            const files = e.target.files;
            if (files?.length) void act(() => uploadVideos(files));
            e.target.value = "";
          }} />
        </label>
        <ExportBar state={state} act={act} />
      </header>
      {error && <div className="error" onClick={() => setError(null)}>{error} ✕</div>}
      <main>
        <Gallery state={state} act={act} />
        <section className="center">
          <Timeline state={state} act={act} selected={selectedClip} onSelect={setSelectedClip} />
          {clip ? (
            <TrimPanel key={clip.clipId} state={state} clip={clip} act={act} />
          ) : (
            <div className="panel empty">Select a clip on the timeline to preview and trim it.</div>
          )}
        </section>
        <ChatPanel state={state} act={act} />
      </main>
    </div>
  );
}
