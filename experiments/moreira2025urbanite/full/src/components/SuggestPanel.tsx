// Process 4: suggestion_request → candidate_nodes → selected_node.
import { useState } from 'react';
import { NODE_TYPE_LABEL, type CandidateNode } from '../types';
import { TYPE_COLOR } from './FlowCanvas';

export function SuggestPanel({
  candidates,
  busy,
  onSuggest,
  onPick,
  onClose,
}: {
  candidates: CandidateNode[] | null;
  busy?: string;
  onSuggest: (request: string) => void;
  onPick: (c: CandidateNode) => void;
  onClose: () => void;
}) {
  const [request, setRequest] = useState('');
  return (
    <div className="suggest-panel">
      <div className="row">
        <b>What should come next?</b>
        <span className="spacer" />
        <button className="link" onClick={onClose}>close</button>
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          onSuggest(request);
        }}
      >
        <input value={request} onChange={(e) => setRequest(e.target.value)} placeholder="optional: e.g. compare boroughs, add a map of hotspots…" />
        <button className="primary" disabled={!!busy}>{busy ? 'Thinking…' : candidates ? 'Suggest again' : 'Suggest'}</button>
      </form>
      {busy && <div className="muted"><span className="spinner" /> {busy}</div>}
      {candidates?.map((c, i) => (
        <div key={i} className="suggestion" style={{ borderLeftColor: TYPE_COLOR[c.type] }}>
          <div className="row">
            <span className="pill" style={{ background: TYPE_COLOR[c.type], color: 'white' }}>{NODE_TYPE_LABEL[c.type]}</span>
            <b>{c.label}</b>
            <span className="spacer" />
            <button className="small primary" disabled={!!busy} onClick={() => onPick(c)}>Add</button>
          </div>
          <div>{c.subtask}</div>
          <div className="muted small">
            {c.connect_from.length ? `input from ${c.connect_from.join(', ')}` : 'no inputs'} · {c.rationale}
          </div>
        </div>
      ))}
    </div>
  );
}
