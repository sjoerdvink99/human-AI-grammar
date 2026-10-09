import { useEffect, useState } from 'react';
import { api, type ProjectSummary } from '../lib/api.ts';

export function ProjectList() {
  const [items, setItems] = useState<ProjectSummary[]>([]);
  useEffect(() => {
    api.list().then(setItems).catch(() => setItems([]));
  }, []);
  if (!items.length) return null;
  return (
    <section className="card">
      <h2>Previous videos</h2>
      <ul className="project-list">
        {items.map((p) => (
          <li key={p.id}>
            <a href={`#/p/${p.id}`}>
              <img src={p.thumbnail} alt="" />
              <div>
                <strong>{p.metadata.title}</strong>
                <span>
                  {p.metadata.channel} · {new Date(p.createdAt).toLocaleString()} · <em className={`status ${p.status}`}>{p.status}</em>
                </span>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
