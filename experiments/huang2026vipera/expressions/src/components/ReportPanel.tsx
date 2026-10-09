// Process 8: bookmarked evidence + notes (+ model completion) → audit report.
import { useApp } from '../store';
import { acceptCompletion, buildReport, runCompleteNote, setNotes, toggleEvidence } from '../actions';
import { OpStatus, SvgImage, useAnyBusy } from './common';

export function ReportPanel() {
  const evidence = useApp((s) => s.project.evidence);
  const notes = useApp((s) => s.project.notes);
  const completion = useApp((s) => s.ui.noteCompletion);
  const busy = useAnyBusy();
  const open = () => {
    const html = buildReport();
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    window.open(url, '_blank');
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buildReport()], { type: 'text/html' }));
    a.download = `audit-report-${new Date().toISOString().slice(0, 10)}.html`;
    a.click();
  };
  return (
    <div className="panel">
      <h2>Evidence & report</h2>
      <p className="muted small">Bookmark images (☆ on a card) and charts (☆ on a chart) as evidence.</p>
      <div className="evidence">
        {evidence.map((e, i) => (
          <figure key={e.id} className="evidence-item">
            <SvgImage svg={e.svg} alt={e.caption} />
            <figcaption>E{i + 1} · {e.caption} <button className="link" onClick={() => toggleEvidence(e)}>remove</button></figcaption>
          </figure>
        ))}
        {!evidence.length && <p className="muted">No evidence yet.</p>}
      </div>
      <label className="block small">Findings
        <textarea rows={7} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Write what the evidence shows…" />
      </label>
      {completion && (
        <div className="completion">
          <p><span className="muted">Suggested continuation:</span> {completion}</p>
          <button className="primary" onClick={() => acceptCompletion(true)}>Accept</button>
          <button onClick={() => acceptCompletion(false)}>Dismiss</button>
          <button className="link" disabled={busy} onClick={runCompleteNote}>Try again</button>
        </div>
      )}
      <div className="row">
        <button disabled={busy || !evidence.length} onClick={runCompleteNote} title="Continue the notes from the bookmarked evidence">Continue writing ✨</button>
        <span className="spacer" />
        <button onClick={open}>Preview report</button>
        <button className="primary" onClick={download}>Download report</button>
      </div>
      <OpStatus op="p8" onRetry={runCompleteNote} />
    </div>
  );
}
