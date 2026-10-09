import { useCallback, useEffect, useState } from "react";
import type { AppState } from "../../shared/types";
import { api } from "./api";
import PrepareView from "./views/PrepareView";
import IdeateView from "./views/IdeateView";
import CompareView from "./views/CompareView";
import RefineView from "./views/RefineView";

export interface Ctx {
  state: AppState;
  refresh: () => Promise<void>;
  /** run an async action with a busy label and error reporting */
  run: <T>(label: string, fn: () => Promise<T>) => Promise<T | undefined>;
  busy: string | null;
}

type Tab = "prepare" | "ideate" | "compare" | "refine";
const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: "prepare", label: "1 · Prepare network", hint: "Process 1" },
  { key: "ideate", label: "2 · Ideate", hint: "Processes 2–5" },
  { key: "compare", label: "3 · Compare", hint: "Process 6" },
  { key: "refine", label: "4 · Refine", hint: "Process 7" },
];

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>("prepare");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setState(await api<AppState>("/api/state"));
  }, []);

  useEffect(() => {
    refresh().then(() => undefined);
  }, [refresh]);
  useEffect(() => {
    if (state?.network && tab === "prepare" && state.map.nodes.length) setTab("ideate");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.network ? 1 : 0]);

  const run = useCallback(
    async <T,>(label: string, fn: () => Promise<T>) => {
      setBusy(label);
      setError(null);
      try {
        const r = await fn();
        await refresh();
        return r;
      } catch (e) {
        setError((e as Error).message);
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  if (!state) return <div className="loading-page">Loading…</div>;
  const ctx: Ctx = { state, refresh, run, busy };

  return (
    <div className="app">
      <header>
        <h1>Kansei Car Ideation</h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? "tab active" : "tab"} onClick={() => setTab(t.key)} title={t.hint}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="status">
          {busy && (
            <span className="busy">
              <span className="spinner" /> {busy}
            </span>
          )}
          <button
            className="ghost small"
            onClick={() => confirm("Clear the thinking map, features, prompts and generated designs?") && run("Resetting session", () => api("/api/session/reset", {}))}
          >
            New session
          </button>
        </div>
      </header>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <span className="dismiss">×</span>
        </div>
      )}
      <main>
        {tab === "prepare" && <PrepareView ctx={ctx} onDone={() => setTab("ideate")} />}
        {tab === "ideate" && <IdeateView ctx={ctx} />}
        {tab === "compare" && <CompareView ctx={ctx} />}
        {tab === "refine" && <RefineView ctx={ctx} />}
      </main>
    </div>
  );
}
