// P8 · select images and charts (r31), write a note (r32), let model_5 expand it (r33),
// accept or keep your own (r32_2), and compose the report (r34).
import { Status } from '../components/Status';
import { svgUri } from '../api';
import { composeReportNow, runP8Expand } from '../pipelines';
import { setState, useStore } from '../store';

export function ReportPanel() {
  const sets = useStore((s) => s.sets);
  const charts = useStore((s) => s.charts);
  const selection = useStore((s) => s.reportSelection);
  const note = useStore((s) => s.note);
  const expanded = useStore((s) => s.expandedNote);
  const html = useStore((s) => s.reportHtml);
  const busy = useStore((s) => s.busy.p8);

  const toggle = (id: string) =>
    setState((s) => ({
      reportSelection: s.reportSelection.includes(id) ? s.reportSelection.filter((x) => x !== id) : [...s.reportSelection, id],
    }));

  const openReport = () => {
    const out = composeReportNow();
    const url = URL.createObjectURL(new Blob([out], { type: 'text/html' }));
    window.open(url, '_blank');
  };
  const download = () => {
    const out = html ?? composeReportNow();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out], { type: 'text/html' }));
    a.download = 'system-x-report.html';
    a.click();
  };

  return (
    <div className="stack">
      <h3>1. Pick figures</h3>
      {charts.length > 0 && (
        <div className="pick-list">
          {charts.map((c) => (
            <label key={c.id} className="check small">
              <input type="checkbox" checked={selection.includes(c.id)} onChange={() => toggle(c.id)} /> {c.title}
            </label>
          ))}
        </div>
      )}
      {sets.map((s, i) => (
        <div key={s.id}>
          <div className="muted small">Set {i + 1}</div>
          <div className="thumbs">
            {s.images.map((im) => (
              <button
                key={im.id}
                className={selection.includes(im.id) ? 'thumb on' : 'thumb'}
                onClick={() => toggle(im.id)}
                title={im.id}
              >
                <img src={svgUri(im.svg)} alt={im.id} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <h3>2. Write a note</h3>
      <textarea
        rows={4}
        value={note}
        placeholder="What did you find? Short notes are fine."
        onChange={(e) => setState({ note: e.target.value, reportHtml: null })}
      />
      <button disabled={!!busy || !note.trim()} onClick={() => runP8Expand()}>
        Expand with AI
      </button>
      <Status k="p8" />
      {expanded && (
        <div className="suggestion">
          <div className="muted small">Suggested text</div>
          <p>{expanded}</p>
          <div className="row">
            <button className="primary small" onClick={() => setState({ note: expanded, expandedNote: null, reportHtml: null })}>
              Use this
            </button>
            <button className="small" disabled={!!busy} onClick={() => runP8Expand()}>
              Regenerate
            </button>
            <button className="ghost small" onClick={() => setState({ expandedNote: null })}>
              Keep mine
            </button>
          </div>
        </div>
      )}
      <h3>3. Compose</h3>
      <div className="row">
        <button className="primary" disabled={!selection.length && !note.trim()} onClick={openReport}>
          Open report
        </button>
        <button disabled={!selection.length && !note.trim()} onClick={download}>
          Download HTML
        </button>
      </div>
      <p className="muted small">{selection.length} figure(s) selected.</p>
    </div>
  );
}
