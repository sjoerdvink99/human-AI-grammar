// Shows the intermediate representations of process 2: entities, propositions, topic, task, template, evidence.
import { useState } from 'react';
import type { StoryState } from '../../../shared/types.ts';

export default function AnalysisPanel({ story }: { story: StoryState }) {
  const [open, setOpen] = useState(false);
  const { entities, propositions, topic, task, story_template, selected_stats, clip_times } = story;
  return (
    <section className="panel">
      <h3>How the insight was read <button className="link small" onClick={() => setOpen(!open)}>{open ? 'hide' : 'show'}</button></h3>
      <div className="labels">
        <span className="tag topic">topic: {topic.replace('_', ' ')}</span>
        <span className="tag task">task: {task.replace('_', ' ')}</span>
        <span className="tag">template: {story_template.name}</span>
      </div>
      {open && (
        <div className="analysis small">
          <h4>Entities (model_1)</h4>
          <ul>
            {entities.players.map((p) => <li key={p.id}>👤 “{p.mention}” → {p.name} ({p.team})</li>)}
            {entities.teams.map((t) => <li key={t.tricode}>🏀 “{t.mention}” → {t.name}</li>)}
            {entities.other.map((o, i) => <li key={i} className="muted">{o.kind}: “{o.text}”</li>)}
          </ul>
          <h4>Propositions (tool_2)</h4>
          <ul>{propositions.map((p, i) => <li key={i}>({p.subject}; <i>{p.relation}</i>; {p.object})</li>)}</ul>
          <h4>Evidence (tool_4)</h4>
          <table className="box">
            <thead><tr><th /><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th></tr></thead>
            <tbody>{selected_stats.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.PTS}</td><td>{s.REB}</td><td>{s.AST}</td><td>{s.FG3M}</td></tr>)}</tbody>
          </table>
          <h4>Template slots (tool_4)</h4>
          <ol>{story_template.slots.map((s, i) => <li key={i}>{s.role} <span className="muted">({s.rule}, focus {s.focus})</span></li>)}</ol>
          <h4>Clip times read by OCR (tool_3)</h4>
          <p className="muted">{clip_times.filter((c) => c.elapsed != null).length} of {clip_times.length} clips read · e.g. “{clip_times[0]?.rawText}”</p>
        </div>
      )}
    </section>
  );
}
