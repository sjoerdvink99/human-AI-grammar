import { useEffect, useState } from 'react';
import { api, type ProjectSummary } from './api';
import UploadForm from './components/UploadForm';
import Editor from './components/Editor';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHash();
  const projectId = hash.match(/^#\/p\/([a-z0-9-]+)/)?.[1];
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  useEffect(() => {
    if (!projectId) api.list().then(setProjects).catch(() => setProjects([]));
  }, [projectId]);

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          System&nbsp;X <span>video → tutorial</span>
        </a>
      </header>
      {projectId ? (
        <Editor key={projectId} id={projectId} />
      ) : (
        <main className="home">
          <UploadForm onCreated={(id) => (location.hash = `#/p/${id}`)} />
          {projects.length > 0 && (
            <section className="card">
              <h2>Projects</h2>
              <ul className="projects">
                {projects.map((p) => (
                  <li key={p.id}>
                    <a href={`#/p/${p.id}`}>{p.name}</a> <small>{new Date(p.createdAt).toLocaleString()}</small>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </main>
      )}
    </div>
  );
}
