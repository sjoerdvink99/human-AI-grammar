// Process 3: sessions* -> [human select] session_filters -> [tool select] matching_sessions* -> [human select] session
import { useEffect, useMemo, useState } from "react";
import { api, fmtTime } from "../api.ts";
import type { SessionFilters, SessionSummary } from "../../shared/types.ts";
import { labelColor } from "../../shared/tools.ts";

export function SessionBrowser({ onOpen }: { onOpen: (id: string) => void }) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [filters, setFilters] = useState<SessionFilters>({});
  const [matching, setMatching] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = () => api<SessionSummary[]>("/api/sessions").then(setSessions).catch((e) => setError(e.message));
  useEffect(() => { reload(); }, []);

  // [tool select] runs whenever the filter selection changes
  useEffect(() => {
    const h = setTimeout(() => {
      api<SessionSummary[]>("/api/sessions/filter", { body: filters }).then(setMatching).catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(h);
  }, [filters, sessions]);

  const allObjects = useMemo(() => [...new Set(sessions.flatMap((s) => s.objectLabels))].sort(), [sessions]);
  const allActions = useMemo(() => [...new Set(sessions.flatMap((s) => s.actionLabels))].sort(), [sessions]);
  const set = (patch: Partial<SessionFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const toggleIn = (key: "objects" | "actions", v: string) => {
    const cur = filters[key] ?? [];
    set({ [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const num = (v: string) => (v === "" ? undefined : Number(v));
  const remove = async (id: string) => {
    if (!confirm("Delete this session and its frames?")) return;
    setSessions(await api<SessionSummary[]>(`/api/sessions/${id}`, { method: "DELETE" }));
  };

  return (
    <div className="sessions">
      <aside className="filters panel">
        <h3>Filter sessions</h3>
        <label>Text<input value={filters.text ?? ""} placeholder="name or task" onChange={(e) => set({ text: e.target.value || undefined })} /></label>
        <div className="row">
          <label>From<input type="date" value={filters.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} /></label>
          <label>To<input type="date" value={filters.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} /></label>
        </div>
        <div className="row">
          <label>Min duration (s)<input type="number" min={0} value={filters.minDuration ?? ""} onChange={(e) => set({ minDuration: num(e.target.value) })} /></label>
          <label>Max duration (s)<input type="number" min={0} value={filters.maxDuration ?? ""} onChange={(e) => set({ maxDuration: num(e.target.value) })} /></label>
        </div>
        <label>Task errors
          <select value={filters.hasErrors == null ? "" : String(filters.hasErrors)} onChange={(e) => set({ hasErrors: e.target.value === "" ? undefined : e.target.value === "true" })}>
            <option value="">any</option>
            <option value="true">with errors</option>
            <option value="false">without errors</option>
          </select>
        </label>
        <h4>Contains objects</h4>
        <div className="chips">
          {allObjects.length === 0 && <span className="muted small">none recorded yet</span>}
          {allObjects.map((o) => (
            <button key={o} className={`chip ${filters.objects?.includes(o) ? "on" : ""}`} style={{ borderColor: labelColor(o) }} onClick={() => toggleIn("objects", o)}>{o}</button>
          ))}
        </div>
        <h4>Contains actions</h4>
        <div className="chips">
          {allActions.length === 0 && <span className="muted small">none recorded yet</span>}
          {allActions.map((a) => (
            <button key={a} className={`chip ${filters.actions?.includes(a) ? "on" : ""}`} style={{ borderColor: labelColor(a) }} onClick={() => toggleIn("actions", a)}>{a}</button>
          ))}
        </div>
        <button className="ghost" onClick={() => setFilters({})}>Clear filters</button>
      </aside>
      <section className="session-list">
        <div className="section-head">
          <h2>Sessions <span className="muted">{matching?.length ?? 0} of {sessions.length}</span></h2>
          <button className="ghost" onClick={reload}>Refresh</button>
        </div>
        {error && <div className="banner error">{error}</div>}
        {sessions.length === 0 && <p className="muted">No sessions yet. Record one from the Live view.</p>}
        <table className="list">
          <thead>
            <tr><th>Name</th><th>Started</th><th>Duration</th><th>Predictions</th><th>Max step</th><th>Errors</th><th>Objects</th><th /></tr>
          </thead>
          <tbody>
            {(matching ?? []).map((s) => (
              <tr key={s.id} onClick={() => onOpen(s.id)} className="clickable">
                <td><strong>{s.name}</strong><div className="muted small">{s.taskDescription.split("\n")[0]}</div></td>
                <td>{new Date(s.startedAt).toLocaleString()}</td>
                <td>{fmtTime(s.duration)}</td>
                <td>{s.perceptionCount}</td>
                <td>{s.maxStepReached}</td>
                <td>{s.errorCount}</td>
                <td className="small">{s.objectLabels.slice(0, 6).join(", ")}{s.objectLabels.length > 6 ? "…" : ""}</td>
                <td><button className="ghost small" onClick={(e) => { e.stopPropagation(); remove(s.id); }}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
