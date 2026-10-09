// Process 3 (topics → criterion suggestions → confidence → verified) and Process 4 [human select].
import { useState } from 'react';
import { setUi, useApp } from '../store';
import { runChooseTopic, runProcess4, runSuggestTopics } from '../actions';
import { CONFIDENCE_THRESHOLD, verifySuggestions } from '../../shared/tools';
import { OpStatus, SvgImage, useAnyBusy } from './common';

export function SuggestPanel() {
  const topics = useApp((s) => s.project.suggestedTopics);
  const topic = useApp((s) => s.project.guidanceTopic);
  const suggestions = useApp((s) => s.project.criterionSuggestions);
  const criteria = useApp((s) => s.project.criteria);
  const images = useApp((s) => s.project.images);
  const busy = useAnyBusy();
  const [custom, setCustom] = useState('');
  const [showRejected, setShowRejected] = useState(false);
  const verified = verifySuggestions(suggestions); // [tool_1 select]
  const rejected = suggestions.filter((s) => !verified.includes(s));
  const used = (e: string, a: string) => criteria.some((c) => c.entity === e.toLowerCase().trim() && c.attribute === a.toLowerCase().trim());

  const renderSuggestion = (s: (typeof suggestions)[number], ok: boolean) => (
    <div
      key={s.id}
      className={`suggestion ${ok ? '' : 'rejected'}`}
      onMouseEnter={() => setUi((u) => ({ ...u, highlightImageIds: s.comparisonImageIds }))}
      onMouseLeave={() => setUi((u) => ({ ...u, highlightImageIds: [] }))}
    >
      <div className="suggestion-head">
        <b>{s.entity} · {s.attribute}</b>
        <span className="confidence" title={s.confidenceReason}>
          <span className="meter"><span style={{ width: `${Math.round((s.confidence ?? 0) * 100)}%` }} /></span>
          {Math.round((s.confidence ?? 0) * 100)}%
        </span>
      </div>
      <div className="values">{s.options.map((o) => <span key={o} className="value opt">{o}</span>)}</div>
      <p className="small">{s.rationale}</p>
      {s.confidenceReason && <p className="small muted">Check: {s.confidenceReason}</p>}
      <div className="comparison-images">
        {s.comparisonImageIds.map((id) => {
          const img = images.find((i) => i.id === id);
          return img ? <SvgImage key={id} svg={img.svg} alt={id} className="mini" /> : null;
        })}
      </div>
      {ok && (
        <button className="primary" disabled={busy || used(s.entity, s.attribute)} onClick={() => runProcess4(s)}>
          {used(s.entity, s.attribute) ? 'Added' : 'Audit with this criterion'}
        </button>
      )}
    </div>
  );

  return (
    <div className="panel">
      <h2>Suggest criteria</h2>
      <button disabled={busy} onClick={runSuggestTopics}>{topics.length ? 'Suggest new topics' : 'Suggest auditing topics'}</button>
      <OpStatus op="p3" onRetry={() => (topic ? runChooseTopic(topic) : runSuggestTopics())} />
      {topics.length > 0 && (
        <div className="topics">
          {topics.map((t) => (
            <button key={t} className={`topic ${t === topic ? 'on' : ''}`} disabled={busy} onClick={() => runChooseTopic(t)}>{t}</button>
          ))}
        </div>
      )}
      <div className="row">
        <input placeholder="…or your own topic" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <button disabled={busy || !custom.trim()} onClick={() => runChooseTopic(custom.trim())}>Use topic</button>
      </div>
      {topic && suggestions.length > 0 && (
        <>
          <h3>Verified suggestions for “{topic}”</h3>
          <p className="muted small">Kept when the verifier's confidence ≥ {Math.round(CONFIDENCE_THRESHOLD * 100)}%. Hover to highlight comparison images.</p>
          {verified.length ? verified.map((s) => renderSuggestion(s, true)) : <p className="muted">No suggestion passed verification.</p>}
          {rejected.length > 0 && (
            <button className="link" onClick={() => setShowRejected(!showRejected)}>
              {showRejected ? 'Hide' : 'Show'} {rejected.length} filtered out
            </button>
          )}
          {showRejected && rejected.map((s) => renderSuggestion(s, false))}
          <button className="link" disabled={busy} onClick={() => runChooseTopic(topic)}>Regenerate suggestions</button>
        </>
      )}
    </div>
  );
}
