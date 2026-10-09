import { useEffect, useState } from "react";
import { api, type ProjectSummary } from "./api";
import { LaunchPage } from "./components/LaunchPage";
import { Editor } from "./components/Editor";

function useHashRoute(): string {
  const [hash, setHash] = useState(window.location.hash || "#/");
  useEffect(() => {
    const on = () => setHash(window.location.hash || "#/");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

export function navigate(to: string) {
  window.location.hash = to;
}

export function App() {
  const route = useHashRoute();
  const m = route.match(/^#\/p\/([a-z0-9_]+)/);
  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          <span className="brand-mark">?</span> Questionnaire Studio
        </a>
        <span className="topbar-sub">surveys · interview guides · conversation guides</span>
      </header>
      {m ? <Editor key={m[1]} projectId={m[1]} /> : route.startsWith("#/new") ? <LaunchPage /> : <ProjectList />}
    </div>
  );
}

function ProjectList() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<ProjectSummary[]>("/api/projects").then(setProjects, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  return (
    <main className="page narrow">
      <div className="row space">
        <h1>Your projects</h1>
        <button className="primary" onClick={() => navigate("/new")}>
          + New project
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {projects === null ? (
        <p className="muted">Loading…</p>
      ) : projects.length === 0 ? (
        <div className="empty">
          <p>No projects yet. Start by describing your engagement — the studio drafts a questionnaire you can edit.</p>
        </div>
      ) : (
        <ul className="project-list">
          {projects.map((p) => (
            <li key={p.id}>
              <a href={`#/p/${p.id}`}>
                <strong>{p.title || "Untitled"}</strong>
                <span className="muted">
                  {p.guideType} · edited {new Date(p.updatedAt).toLocaleString()}
                </span>
              </a>
              <button
                className="ghost small"
                onClick={async () => {
                  if (!confirm(`Delete "${p.title}"?`)) return;
                  await api(`/api/projects/${p.id}`, undefined, "DELETE");
                  load();
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
