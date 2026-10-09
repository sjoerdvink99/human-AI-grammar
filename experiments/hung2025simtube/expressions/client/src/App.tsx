import { useEffect, useState } from 'react';
import { NewProject } from './NewProject.tsx';
import { ProjectView } from './ProjectView.tsx';
import { PersonaLibrary } from './PersonaLibrary.tsx';
import { api, media, timeAgo, type ProjectSummary } from './api.ts';

function useHash() {
  const [hash, setHash] = useState(location.hash.slice(1));
  useEffect(() => {
    const on = () => setHash(location.hash.slice(1));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  useEffect(() => {
    api.projects().then(setProjects).catch(() => {});
  }, [hash]);
  const [route, arg] = hash.split('/');

  return (
    <div className="app">
      <header className="topbar">
        <a href="#" className="brand">▶ System&nbsp;X</a>
        <span className="tagline">Preview the comment section before you publish</span>
        <nav>
          <a href="#new" className={route === 'new' || !route ? 'active' : ''}>New video</a>
          <a href="#personas" className={route === 'personas' ? 'active' : ''}>Persona library</a>
        </nav>
      </header>
      <div className="layout">
        <aside className="sidebar">
          <h3>Your videos</h3>
          {projects.length === 0 && <p className="muted small">No videos yet.</p>}
          {projects.map((p) => (
            <a key={p.id} href={`#p/${p.id}`} className={`side-item ${arg === p.id ? 'active' : ''}`}>
              {p.thumbnail ? <img src={media(p.id, p.thumbnail)} alt="" /> : <div className="thumb-ph" />}
              <div>
                <div className="side-title">{p.title}</div>
                <div className="muted small">{timeAgo(p.createdAt)} · {p.runs} run{p.runs === 1 ? '' : 's'}</div>
              </div>
            </a>
          ))}
        </aside>
        <main className="main">
          {route === 'p' && arg ? <ProjectView key={arg} id={arg} /> : route === 'personas' ? <PersonaLibrary /> : <NewProject />}
        </main>
      </div>
    </div>
  );
}
