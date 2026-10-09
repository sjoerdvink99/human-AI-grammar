import type { Project } from '../../../shared/types.ts';
import { fileUrl } from '../api.ts';
import { fmtDur } from './ProjectPage.tsx';

/** Shows what the system understood about the video: summary, keywords, panels and the audience it chose. */
export function AnalysisPanel({ project }: { project: Project }) {
  const scores = new Map((project.persona_scores ?? []).map((s) => [s.personaId, s.score]));
  const max = Math.max(...(project.persona_scores ?? []).map((s) => s.score), 0.0001);
  return (
    <details className="card analysis">
      <summary>How the audience was simulated</summary>
      <h3>Video summary</h3>
      <p>{project.summary}</p>
      <div className="chips">{project.keywords?.map((k) => <span key={k} className="chip">{k}</span>)}</div>

      <h3>Selected audience ({project.selected_personas?.length})</h3>
      <ul className="persona-scores">
        {project.selected_personas?.map((p) => (
          <li key={p.id}>
            <span className="name">@{p.name}</span>
            <span className="bar"><span style={{ width: `${(100 * (scores.get(p.id) ?? 0)) / max}%` }} /></span>
            <span className="muted small">{(scores.get(p.id) ?? 0).toFixed(2)}</span>
            <div className="muted small desc">{p.description}</div>
          </li>
        ))}
      </ul>

      <h3>Scenes</h3>
      <div className="panels">
        {project.panel_dialogues?.map((pd, i) => (
          <figure key={pd.index}>
            <img src={fileUrl(project, pd.imageFile)} alt={`panel ${i + 1}`} />
            <figcaption>
              <span className="muted small">{fmtDur(pd.start)}–{fmtDur(pd.end)}</span>
              {pd.dialogue && <q>{pd.dialogue}</q>}
              <p>{project.captions?.[i]}</p>
            </figcaption>
          </figure>
        ))}
      </div>
    </details>
  );
}
