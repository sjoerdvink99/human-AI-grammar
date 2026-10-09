import { useEffect, useState } from 'react';
import type { StepProps } from '../App';
import { api } from '../api';
import PlanView, { CATEGORY_COLOR } from './PlanView';
import TourGraphView from './TourGraphView';

function RuleCode({ source }: { source: string }) {
  return (
    <pre className="code">
      {source.split('\n').map((l, i) => (
        <div key={i}>
          {l.split(/(\b(?:ROOM|RULE|WHEN|ENTER|CIRCLE|PLAY|CATEGORY|PRIORITY|END)\b|"[^"]*")/).map((tok, j) =>
            /^(ROOM|RULE|WHEN|ENTER|CIRCLE|PLAY|CATEGORY|PRIORITY|END)$/.test(tok) ? <span key={j} className="kw">{tok}</span>
              : /^"/.test(tok) ? <span key={j} className="str">{tok}</span>
              : <span key={j}>{tok}</span>,
          )}
        </div>
      ))}
    </pre>
  );
}

/** Process 4: (r10_2)* -> [tool_4 translate] -> (r12 rules)* -> [tool_4 compose] -> (r13 tour graph) */
export default function Process4Compile({ project, setProject, goTo }: StepProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const compile = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('p4/translate', {});
      setProject(await api('p4/compose', {}));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // tool steps run automatically when their input is ready
  useEffect(() => {
    if (project.r10_2 && !project.r13 && !busy) compile();
  }, [project.r10_2]);

  return (
    <section className="split">
      <div className="panel">
        <h2>4 · Compile tour</h2>
        <p className="hint">Each room table is compiled into trigger rules; the rules are combined into a tour graph.</p>
        <button disabled={busy} onClick={compile}>{busy ? 'Compiling…' : 'Recompile'}</button>
        {error && <p className="error">{error}</p>}
        <h3>Rules (r12)</h3>
        {(project.r12 ?? []).map((rs) => <RuleCode key={rs.room} source={rs.source} />)}
      </div>
      <div className="stage">
        <h3>Tour graph (r13)</h3>
        {project.r13 && project.r1 && project.r2 && (
          <>
            <PlanView plan={project.r1} image={project.r2} className="dim">
              <TourGraphView graph={project.r13} />
            </PlanView>
            <div className="legend">
              {Object.entries(CATEGORY_COLOR).map(([k, c]) => <span key={k}><i style={{ background: c }} />{k}</span>)}
              <span><i className="line" /> next stop</span>
              <span><i className="line dashed" /> same room</span>
            </div>
            <ol className="order">
              {project.r13.nodes.map((n) => <li key={n.id}>{n.zoneId} <span className="muted">· {n.room} · {n.category}</span></li>)}
            </ol>
            <button className="primary" onClick={() => goTo(5)}>Next: simulate →</button>
          </>
        )}
      </div>
    </section>
  );
}
