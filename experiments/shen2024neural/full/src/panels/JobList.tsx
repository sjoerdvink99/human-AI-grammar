import { useEffect, useState } from 'react';
import { useApp } from '../store';

export function JobList() {
  const { jobs } = useApp();
  const [, tick] = useState(0);
  const running = jobs.some((j) => j.status === 'running');
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  if (!jobs.length) return null;
  return (
    <section className="jobs">
      <h3>Jobs</h3>
      <ul>
        {jobs.slice(0, 8).map((j) => (
          <li key={j.id} className={j.status}>
            <span className="status">{j.status === 'running' ? <span className="spinner" /> : j.status === 'done' ? '✓' : '⚠'}</span>
            <span className="label">{j.label}</span>
            <span className="time">{Math.round(((j.ended ?? Date.now()) - j.started) / 1000)}s</span>
            {j.error && <div className="err">{j.error}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}
