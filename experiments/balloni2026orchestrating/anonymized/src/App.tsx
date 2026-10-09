import { useEffect, useState } from "react";
import { api } from "./api";
import type { EditOptions, Region, Session } from "./types";
import { InputPanel } from "./components/InputPanel";
import { PipelineStatus } from "./components/PipelineStatus";
import { Gallery } from "./components/Gallery";
import { ChecksView } from "./components/ChecksView";
import { EditPanel } from "./components/EditPanel";
import { ReviewPanel } from "./components/ReviewPanel";
import { LayoutView } from "./components/LayoutView";

const BUSY = new Set(["generating", "extracting", "decomposing", "answering", "scoring", "revising", "editing"]);
const DEFAULT_OPTIONS: EditOptions = { scope: "regions", strength: "moderate", preserveStyle: true };

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<"gallery" | "checks" | "layout">("gallery");
  const [error, setError] = useState<string | null>(null);
  // Process 2 human-side state
  const [selected, setSelected] = useState<string[]>([]); // r10
  const [instruction, setInstruction] = useState(""); // r11
  const [regions, setRegions] = useState<Record<string, Region[]>>({}); // r12
  const [options, setOptions] = useState<EditOptions>(DEFAULT_OPTIONS); // r13

  const busy = !!session && (BUSY.has(session.stage) || !!session.layoutBusy);

  // Poll while the server is working.
  useEffect(() => {
    if (!session || !busy) return;
    const t = setInterval(() => api.get(session.id).then(setSession).catch((e) => setError(e.message)), 1500);
    return () => clearInterval(t);
  }, [session?.id, busy]);

  const run = async (p: Promise<Session>) => {
    setError(null);
    try {
      setSession(await p);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const start = (ref: string, prompt: string, count: number) => {
    setSelected([]);
    setRegions({});
    setInstruction("");
    setOptions(DEFAULT_OPTIONS);
    setTab("gallery");
    run(api.start(ref, prompt, count));
  };

  // P2.1 human select
  const toggleSelect = (id: string) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    setSelected(next);
    // Prefill r11 from r9 of the first selected image, unless the user already typed something.
    if (!instruction && next.length && session) setInstruction(session.suggestedPrompts[next[0]] ?? "");
  };

  const canSelect = session?.stage === "ready";

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">reference-guided image set · automatic checks · consistent region editing · layout</span>
      </header>
      <aside className="left">
        <InputPanel disabled={busy} onStart={start} session={session} />
        {session && <PipelineStatus session={session} />}
      </aside>
      <main>
        {error && <div className="error">{error}</div>}
        {session?.error && session.stage !== "error" && <div className="warn">Last step failed: {session.error}</div>}
        {session?.stage === "error" && <div className="error">Pipeline failed: {session.error}</div>}
        {!session && <div className="empty">Upload a reference image and write a prompt to start.</div>}
        {session && (
          <>
            <nav className="tabs">
              <button className={tab === "gallery" ? "on" : ""} onClick={() => setTab("gallery")}>Gallery</button>
              <button className={tab === "checks" ? "on" : ""} onClick={() => setTab("checks")} disabled={!session.questionGraphs.length}>
                Checks
              </button>
              <button className={tab === "layout" ? "on" : ""} onClick={() => setTab("layout")} disabled={!session.images.length}>
                Layout
              </button>
            </nav>
            {tab === "gallery" && (
              <Gallery session={session} selected={selected} canSelect={canSelect} onToggle={toggleSelect} />
            )}
            {tab === "checks" && <ChecksView session={session} />}
            {tab === "layout" && <LayoutView session={session} onExtract={() => run(api.layout(session.id))} />}
          </>
        )}
      </main>
      <aside className="right">
        {session && (session.stage === "ready" || session.stage === "editing") && (
          <EditPanel
            session={session}
            selected={selected}
            instruction={instruction}
            setInstruction={setInstruction}
            regions={regions}
            setRegions={setRegions}
            options={options}
            setOptions={setOptions}
            busy={session.stage === "editing"}
            onApply={() => run(api.edit(session.id, { selectedIds: selected, regions, instruction, options }))}
          />
        )}
        {session && (session.stage === "review" || session.stage === "reviewed") && session.pendingEdit && (
          <ReviewPanel
            session={session}
            onVerdict={(v) => run(api.verdict(session.id, v))}
            onEditAgain={() => {
              setRegions({});
              run(api.editAgain(session.id));
            }}
          />
        )}
      </aside>
    </div>
  );
}
