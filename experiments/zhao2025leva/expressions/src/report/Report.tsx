// Process 5: history -> interaction_stream -> selected_path -> selected_history + screenshots
//            -> report_draft -> report_latex -> report
import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { post } from '../api';
import { extractPath, LANES, streamLayout, svgToDataUrl, type Screenshot } from '../tools/extractPath';
import { renderLatex } from '../tools/latexRender';

const KIND_COLOR: Record<string, string> = { data: '#64748b', task: '#7c3aed', selection: '#1d4ed8', insights: '#059669', 'question-insights': '#0891b2', qa: '#d97706' };

/** [tool_1 translate] history -> interaction_stream (visual), with [human select] of a path */
function InteractionStream({ path, toggle }: { path: string[]; toggle: (id: string) => void }) {
  const { history } = useStore();
  const width = Math.max(900, history.length * 70 + 160);
  const nodes = streamLayout(history, width);
  const height = 24 + LANES.length * 44;
  const [hover, setHover] = useState<string | null>(null);
  const chosen = nodes.filter((n) => path.includes(n.entry.id)).sort((a, b) => a.entry.time - b.entry.time);
  return (
    <div className="stream-wrap">
      <svg width={width} height={height}>
        {LANES.map((l, i) => (
          <g key={l}>
            <line x1={110} x2={width - 10} y1={24 + i * 44} y2={24 + i * 44} stroke="#e2e8f0" />
            <text x={8} y={28 + i * 44} fontSize={11} fill="#475569">{l}</text>
          </g>
        ))}
        {nodes.slice(1).map((n, i) => <line key={n.entry.id} x1={nodes[i].x} y1={nodes[i].y} x2={n.x} y2={n.y} stroke="#cbd5e1" strokeDasharray="3 3" />)}
        {chosen.slice(1).map((n, i) => <line key={'p' + n.entry.id} x1={chosen[i].x} y1={chosen[i].y} x2={n.x} y2={n.y} stroke="#f59e0b" strokeWidth={3} />)}
        {nodes.map((n) => (
          <g key={n.entry.id} style={{ cursor: 'pointer' }} onClick={() => toggle(n.entry.id)} onMouseEnter={() => setHover(n.entry.id)} onMouseLeave={() => setHover(null)}>
            <circle cx={n.x} cy={n.y} r={path.includes(n.entry.id) ? 10 : 7} fill={KIND_COLOR[n.entry.kind]} stroke={path.includes(n.entry.id) ? '#f59e0b' : '#fff'} strokeWidth={3} />
            {path.includes(n.entry.id) && <text x={n.x} y={n.y + 4} fontSize={9} textAnchor="middle" fill="#fff">{chosen.findIndex((c) => c.entry.id === n.entry.id) + 1}</text>}
          </g>
        ))}
      </svg>
      <div className="stream-hover">{hover ? history.find((h) => h.id === hover)?.summary : 'Hover a node to see the interaction; click nodes to add them to the report path.'}</div>
    </div>
  );
}

type Stage = 'select' | 'draft' | 'latex' | 'done' | 'error';

export function Report({ onClose }: { onClose: () => void }) {
  const { history } = useStore();
  const [path, setPath] = useState<string[]>([]); // selected_path
  const [stage, setStage] = useState<Stage>('select');
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [latex, setLatex] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<{ selected_history: unknown[]; screenshots: Screenshot[] } | null>(null);
  const [tab, setTab] = useState<'report' | 'latex' | 'draft'>('report');

  const toggle = (id: string) => setPath((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const shotRefs = (s: Screenshot[]) => s.map(({ figure, title, entry }) => ({ figure, title, entry }));

  const toLatex = async (d: string, ex: { screenshots: Screenshot[] }) => {
    setStage('latex');
    const { report_latex } = await post<{ report_latex: string }>('/api/report/latex', { report_draft: d, screenshots: shotRefs(ex.screenshots) });
    setLatex(report_latex);
    setStage('done');
    setTab('report');
  };

  const generate = async () => {
    setError(null);
    try {
      // [tool_1 extract]
      const ex = extractPath(history, path);
      setExtracted(ex);
      setDraft(null);
      setLatex(null);
      setStage('draft');
      // [model generate]~ report_draft
      const { report_draft } = await post<{ report_draft: string }>('/api/report/draft', { selected_history: ex.selected_history, screenshots: shotRefs(ex.screenshots) });
      setDraft(report_draft);
      // [model translate]~ report_latex
      await toLatex(report_draft, ex);
    } catch (e) {
      setError((e as Error).message);
      setStage('error');
    }
  };

  const retranslate = async () => {
    if (!draft || !extracted) return;
    setError(null);
    try { await toLatex(draft, extracted); } catch (e) { setError((e as Error).message); setStage('error'); }
  };

  // [tool_1 execute] report_latex -> report
  const html = useMemo(() => {
    if (!latex || !extracted) return '';
    const figs = Object.fromEntries(extracted.screenshots.map((s) => [s.figure, svgToDataUrl(s.svg)]));
    return renderLatex(latex, figs);
  }, [latex, extracted]);

  const download = (name: string, text: string, type = 'text/plain') => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
  };

  const busy = stage === 'draft' || stage === 'latex';
  return (
    <div className="report-mode">
      <header className="report-head no-print">
        <h2>Report</h2>
        <span className="muted">1 · pick a path through your history → 2 · draft → 3 · LaTeX → 4 · rendered report</span>
        <button onClick={onClose}>Back to workspace</button>
      </header>
      <section className="no-print">
        <h3>Interaction stream <span className="muted">({history.length} interactions, {path.length} selected)</span></h3>
        <InteractionStream path={path} toggle={toggle} />
        <div className="row">
          <button onClick={() => setPath(history.filter((h) => h.kind !== 'data' && h.kind !== 'task').map((h) => h.id))}>Select all findings</button>
          <button onClick={() => setPath([])}>Clear path</button>
          <button className="primary" disabled={!path.length || busy} onClick={generate}>{draft ? '↻ Regenerate report' : 'Generate report'}</button>
          {busy && <span className="loading"><span className="spinner" /> {stage === 'draft' ? 'Model is writing the draft…' : 'Model is translating to LaTeX…'}</span>}
          {error && <span className="error">{error}</span>}
        </div>
      </section>
      {(draft || latex) && (
        <section>
          <div className="tabs no-print">
            <button className={tab === 'report' ? 'on' : ''} disabled={!latex} onClick={() => setTab('report')}>Rendered report</button>
            <button className={tab === 'latex' ? 'on' : ''} disabled={!latex} onClick={() => setTab('latex')}>LaTeX source</button>
            <button className={tab === 'draft' ? 'on' : ''} onClick={() => setTab('draft')}>Draft</button>
            {latex && <button onClick={retranslate} disabled={busy}>↻ Re-translate draft</button>}
            {latex && <button onClick={() => download('report.tex', latex)}>Download .tex</button>}
            {latex && <button onClick={() => window.print()}>Print / Save PDF</button>}
          </div>
          {tab === 'draft' && draft && <pre className="draft">{draft}</pre>}
          {tab === 'latex' && latex && <pre className="latex-src">{latex}</pre>}
          {tab === 'report' && html && <div className="report-paper" dangerouslySetInnerHTML={{ __html: html }} />}
        </section>
      )}
    </div>
  );
}
