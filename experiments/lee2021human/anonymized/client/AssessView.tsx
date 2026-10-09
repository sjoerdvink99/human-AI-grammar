// Process 2 (assess), process 3 (human labels the report) and process 4 (fix loop) share this view,
// because they share r5, r9, r10, r12 and r16.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import embed from 'vega-embed';
import { CHECKS, type CheckId } from '../shared/checks';
import type {
  Example, FeatureVector, FieldMeta, Fix, HumanLabel, Report, Row, Scores, Verdicts, VegaLiteSpec, Weights,
} from '../shared/types';
import { api } from './api';
import { FeatureList, ReportView, ScoreBars } from './widgets';

interface Round {
  version: number; // r5_<version>
  spec: VegaLiteSpec;
  fix?: Fix; // r19 that produced this version (process 4)
  metricScores: Scores; // r13
  combined: Scores; // r14
  verdicts: Verdicts; // r15
  report: Report; // r16
  assessment: number; // which r12 (process-2 run) was composed
}
interface Assessment {
  dataFeatures: FeatureVector; // r9
  chartFeatures: FeatureVector; // r10
  selected: CheckId[]; // r11*
  modelScores: Scores; // r12
}

type StepState = 'idle' | 'running' | 'done' | 'error';
const P2_STEPS = ['tool_1 extract', 'model select', 'model evaluate', 'tool_2 execute', 'tool_3 compose', 'tool_3 assign', 'tool_4 translate'];
const P4_STEPS = ['tool_2 modify', 'tool_2 execute', 'tool_3 compose', 'tool_3 assign', 'tool_4 translate'];

export function AssessView({ weights }: { weights: Weights | null }) {
  const [examples, setExamples] = useState<Example[]>([]);
  const [draft, setDraft] = useState(''); // editor text for r5
  const [versions, setVersions] = useState<VegaLiteSpec[]>([]); // r5_1, r5_2, …
  const [data, setData] = useState<Row[]>([]); // r6
  const [meta, setMeta] = useState<FieldMeta[]>([]); // r7
  const [image, setImage] = useState<string>(''); // r8 (PNG data URL)
  const [uploadedImage, setUploadedImage] = useState(false);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [shownRound, setShownRound] = useState<number>(-1);
  const [steps, setSteps] = useState<{ names: string[]; state: StepState[] }>({ names: [], state: [] });
  const [error, setError] = useState('');
  const [selectedCheck, setSelectedCheck] = useState<CheckId | null>(null); // r18
  const busy = steps.state.includes('running');

  const draftSpec = useMemo<VegaLiteSpec | null>(() => { try { return JSON.parse(draft); } catch { return null; } }, [draft]);

  useEffect(() => { api<Example[]>('examples').then((ex) => { setExamples(ex); if (ex[0]) loadExample(ex[0]); }); }, []);

  function loadExample(ex: Example) {
    setDraft(JSON.stringify(ex.spec, null, 2));
    setData(ex.data);
    setMeta(ex.fieldMeta);
    setVersions([]); setAssessments([]); setRounds([]); setShownRound(-1); setSelectedCheck(null);
    setUploadedImage(false); setError(''); setSteps({ names: [], state: [] });
  }

  async function uploadCsv(file: File) {
    const rows = parseCsv(await file.text());
    if (!rows.length) return setError('CSV has no rows');
    const name = `upload-${Date.now().toString(36)}`;
    const { url } = await api('datasets', { name, rows });
    setData(rows);
    const fields = Object.keys(rows[0]);
    setMeta(fields.map((f) => ({ field: f, type: rows.every((r) => typeof r[f] === 'number') ? 'quantitative' : /^\d{4}-\d{2}-\d{2}/.test(String(rows[0][f])) ? 'temporal' : 'nominal', description: '' })));
    const [a, b] = fields;
    setDraft(JSON.stringify({ data: { url }, mark: 'point', encoding: { x: { field: a, type: 'nominal' }, y: { field: b, type: 'quantitative' } } }, null, 2));
    setVersions([]); setAssessments([]); setRounds([]); setShownRound(-1); setUploadedImage(false);
  }

  // Run steps sequentially with a visible stepper.
  async function runSteps<T>(names: string[], body: (step: <R>(i: number, f: () => Promise<R>) => Promise<R>) => Promise<T>) {
    const state: StepState[] = names.map(() => 'idle');
    setSteps({ names, state: [...state] });
    setError('');
    const step = async <R,>(i: number, f: () => Promise<R>) => {
      state[i] = 'running'; setSteps({ names, state: [...state] });
      try { const r = await f(); state[i] = 'done'; setSteps({ names, state: [...state] }); return r; }
      catch (e) { state[i] = 'error'; setSteps({ names, state: [...state] }); throw e; }
    };
    try { return await body(step); } catch (e: any) { setError(e.message); }
  }

  /** Shared tail of processes 2 and 4: execute → compose → assign → translate. */
  async function scoreAndRender(step: any, offset: number, spec: VegaLiteSpec, version: number, modelScores: Scores) {
    const ex = await step(offset, () => api('execute', { spec })); // r13
    if (ex.error) throw new Error(`Spec failed to execute: ${ex.error}`);
    const { combined } = await step(offset + 1, () => api('compose', { modelScores, metricScores: ex.scores })); // r14
    const { verdicts } = await step(offset + 2, () => api('assign', { combined })); // r15
    const { report } = await step(offset + 3, () => api('translate', { spec, combined, verdicts, specVersion: version })); // r16
    return { metricScores: ex.scores as Scores, combined: combined as Scores, verdicts: verdicts as Verdicts, report: report as Report };
  }

  // ---- Process 2 ----
  async function runAssessment() {
    if (!weights) return setError('Train the quality model (r4) first.');
    if (!draftSpec) return setError('Spec is not valid JSON.');
    let vs = versions;
    if (!vs.length || JSON.stringify(vs[vs.length - 1]) !== JSON.stringify(draftSpec)) vs = [...vs, draftSpec];
    setVersions(vs);
    const version = vs.length;
    const spec = vs[version - 1];
    const img = uploadedImage ? image : await captureImage(spec);
    if (!uploadedImage) setImage(img);
    await runSteps(P2_STEPS, async (step) => {
      const { dataFeatures, chartFeatures } = await step(0, () => api('p2/extract', { spec, data, fieldMeta: meta }));
      const ctx = { weights, spec, dataFeatures, chartFeatures, image: img };
      const { selected } = await step(1, () => api('p2/select', ctx));
      const { modelScores } = await step(2, () => api('p2/evaluate', { ...ctx, selected }));
      const a: Assessment = { dataFeatures, chartFeatures, selected, modelScores };
      const idx = assessments.length;
      setAssessments((as) => [...as, a]);
      const out = await scoreAndRender(step, 3, spec, version, modelScores);
      setRounds((rs) => { setShownRound(rs.length); return [...rs, { version, spec, ...out, assessment: idx }]; });
      setSelectedCheck(null);
    });
  }

  // ---- Process 4 ----
  async function applyFixLoop(fix: Fix) {
    const current = rounds[rounds.length - 1];
    if (!current) return;
    const modelScores = assessments[current.assessment].modelScores; // r12_1 carried forward unchanged
    await runSteps(P4_STEPS, async (step) => {
      const { spec } = await step(0, () => api('modify', { spec: versions[versions.length - 1], fix })); // r5_{n+1}
      const version = versions.length + 1;
      setVersions((vs) => [...vs, spec]);
      setDraft(JSON.stringify(spec, null, 2));
      const out = await scoreAndRender(step, 1, spec, version, modelScores);
      setRounds((rs) => { setShownRound(rs.length); return [...rs, { version, spec, fix, ...out, assessment: current.assessment }]; });
      setSelectedCheck(null);
    });
  }

  const round = rounds[shownRound];
  const latest = shownRound === rounds.length - 1;
  const assessment = round ? assessments[round.assessment] : assessments[assessments.length - 1];
  const onSelect = useCallback((id: CheckId) => setSelectedCheck(id), []);

  return (
    <div className="assess">
      <aside className="card inputs">
        <h2>Chart to assess</h2>
        <label>Example <select onChange={(e) => loadExample(examples[+e.target.value])} disabled={busy}>
          {examples.map((ex, i) => <option key={i} value={i}>{ex.name}</option>)}
        </select></label>
        <label>…or upload CSV <input type="file" accept=".csv" onChange={(e) => e.target.files?.[0] && uploadCsv(e.target.files[0])} disabled={busy} /></label>

        <h3>Vega-Lite spec <small>r5 artifact formal{versions.length ? ` · latest r5_${versions.length}` : ''}</small></h3>
        <textarea className={`code ${draftSpec ? '' : 'invalid'}`} value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} rows={14} />

        <h3>Chart image <small>r8 artifact visual</small></h3>
        <ChartPreview spec={draftSpec} uploaded={uploadedImage ? image : ''} />
        <label className="small">Use an uploaded image instead
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            setImage(await fileToDataUrl(f)); setUploadedImage(true);
          }} /></label>
        {uploadedImage && <button className="link" onClick={() => setUploadedImage(false)}>Use rendered chart</button>}

        <h3>Dataset <small>r6 artifact tabular · {data.length} rows</small></h3>
        <DataTable rows={data} />

        <h3>Field metadata <small>r7 artifact tabular</small></h3>
        <table className="dense">
          <thead><tr><th>field</th><th>type</th><th>description</th></tr></thead>
          <tbody>{meta.map((m, i) => (
            <tr key={m.field}>
              <td>{m.field}</td>
              <td><select value={m.type} onChange={(e) => setMeta(meta.map((x, j) => j === i ? { ...x, type: e.target.value as FieldMeta['type'] } : x))}>
                {['quantitative', 'nominal', 'ordinal', 'temporal'].map((t) => <option key={t}>{t}</option>)}</select></td>
              <td><input value={m.description} onChange={(e) => setMeta(meta.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} /></td>
            </tr>))}</tbody>
        </table>

        <button className="primary" onClick={runAssessment} disabled={busy || !weights || !draftSpec}>
          {rounds.length ? 'Re-assess current spec' : 'Run assessment'}
        </button>
        {!weights && <p className="error">No trained model (r4). Train one on the “1 · Train” tab.</p>}
      </aside>

      <main className="results">
        <Stepper steps={steps} />
        {error && <p className="error">{error}</p>}

        {assessment && (
          <section className="card">
            <h2>Model assessment {round && <small>using run #{round.assessment + 1}</small>}</h2>
            <div className="grid3">
              <div><h3>Data features <small>r9</small></h3><FeatureList v={assessment.dataFeatures} /></div>
              <div><h3>Chart features <small>r10</small></h3><FeatureList v={assessment.chartFeatures} /></div>
              <div>
                <h3>Selected checks <small>r11 selection*</small></h3>
                <div className="chips">{assessment.selected.map((id) => <span key={id} className="chip" title={CHECKS[id].description}>{CHECKS[id].title}</span>)}</div>
                <h3>Model scores <small>r12 evaluation</small></h3>
                <ScoreBars s={assessment.modelScores} />
              </div>
            </div>
          </section>
        )}

        {round && (
          <div className="report-area">
            <section className="card">
              <h2>Report <small>r16 artifact visual — click a check to fix it</small></h2>
              <div className="versions">
                {rounds.map((r, i) => (
                  <button key={i} className={i === shownRound ? 'on' : ''} onClick={() => setShownRound(i)}>
                    r5_{r.version} · {r.verdicts.grade}{r.fix ? ' (fix)' : ''}
                  </button>
                ))}
              </div>
              <ReportView svg={round.report.svg} selected={latest ? selectedCheck : null} onSelect={latest ? onSelect : undefined} />
              {!latest && <p className="hint">Viewing an earlier round. Fixes apply to the latest version.</p>}
              {round.fix && <p className="hint">Produced by fix: <code>{JSON.stringify(round.fix)}</code></p>}
              <details><summary>Execution metrics (r13) and composite (r14)</summary>
                <div className="grid2"><div><h3>r13</h3><ScoreBars s={round.metricScores} ids={Object.keys(round.combined.perCheck) as CheckId[]} /></div>
                  <div><h3>r14</h3><ScoreBars s={round.combined} /></div></div>
              </details>
            </section>
            <div className="side">
              {latest && selectedCheck && (
                <FixForm check={selectedCheck} spec={versions[versions.length - 1]} busy={busy} onApply={applyFixLoop} onCancel={() => setSelectedCheck(null)} />
              )}
              <LabelForm key={`${shownRound}`} round={round} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

// ---- Process 4: human specify → r19 ----
function FixForm({ check, spec, busy, onApply, onCancel }: { check: CheckId; spec: VegaLiteSpec; busy: boolean; onApply: (f: Fix) => void; onCancel: () => void }) {
  const info = CHECKS[check];
  const [op, setOp] = useState<Fix['op']>('set');
  const [path, setPath] = useState('');
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setOp('set'); setPath(''); setValue(''); setErr(''); }, [check]);
  const prefill = (f: Fix) => { setOp(f.op); setPath(f.path); setValue(f.value === undefined ? '' : JSON.stringify(f.value)); };
  const current = path ? path.split('.').reduce<any>((o, k) => (o == null ? undefined : o[k]), spec) : undefined;

  function submit() {
    let v: unknown = undefined;
    if (op !== 'remove') {
      if (!value.trim()) return setErr('A value is required');
      try { v = JSON.parse(value); } catch { v = value; }
    }
    if (!path.trim()) return setErr('A path is required');
    setErr('');
    onApply({ op, path: path.trim(), value: v });
  }

  return (
    <section className="card fix">
      <h2>Fix: {info.title} <small>r18 selection → r19 instruction</small></h2>
      <p className="hint">{info.description}</p>
      <div className="chips">{info.suggestions.map((s) => <button key={s.label} className="chip" onClick={() => prefill(s.fix)}>{s.label}</button>)}</div>
      <label>Operation <select value={op} onChange={(e) => setOp(e.target.value as Fix['op'])}>
        <option value="set">set</option><option value="remove">remove</option><option value="swap">swap</option></select></label>
      <label>Path <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="encoding.y.scale.zero" /></label>
      {op !== 'remove' && <label>{op === 'swap' ? 'Other path' : 'Value (JSON)'} <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={op === 'swap' ? 'encoding.y' : 'true'} /></label>}
      {path && <p className="hint">Current value: <code>{current === undefined ? 'undefined' : JSON.stringify(current)}</code></p>}
      {err && <p className="error">{err}</p>}
      <div className="row"><button className="primary" onClick={submit} disabled={busy}>Apply fix &amp; re-check</button><button onClick={onCancel}>Cancel</button></div>
    </section>
  );
}

// ---- Process 3: human assign → r17 ----
function LabelForm({ round }: { round: Round }) {
  const ids = Object.keys(round.combined.perCheck) as CheckId[];
  const [label, setLabel] = useState<HumanLabel>({ rating: 3, perCheck: {}, comment: '' });
  const [saved, setSaved] = useState('');
  async function save() {
    const r = await api('labels', { specVersion: round.version, spec: round.spec, verdicts: round.verdicts, label });
    setSaved(`Saved (${r.count} labels stored)`);
  }
  return (
    <section className="card">
      <h2>Your label <small>r17 label record</small></h2>
      <label>Overall quality
        <span className="stars">{[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={n <= label.rating ? 'on' : ''} onClick={() => setLabel({ ...label, rating: n })}>★</button>))}</span>
      </label>
      <table className="dense"><tbody>{ids.map((id) => (
        <tr key={id}><td>{CHECKS[id].title}</td><td className={`v-${round.verdicts.perCheck[id]}`}>{round.verdicts.perCheck[id]}</td>
          <td>{(['agree', 'disagree'] as const).map((a) => (
            <label key={a} className="inline"><input type="radio" name={`${round.version}-${id}`} checked={label.perCheck[id] === a}
              onChange={() => setLabel({ ...label, perCheck: { ...label.perCheck, [id]: a } })} />{a}</label>))}</td></tr>))}
      </tbody></table>
      <textarea rows={3} placeholder="Comment" value={label.comment} onChange={(e) => setLabel({ ...label, comment: e.target.value })} />
      <button onClick={save}>Save label</button> {saved && <span className="hint">{saved}</span>}
    </section>
  );
}

function Stepper({ steps }: { steps: { names: string[]; state: StepState[] } }) {
  if (!steps.names.length) return null;
  return <ol className="stepper">{steps.names.map((n, i) => <li key={i} className={steps.state[i]}>[{n}]</li>)}</ol>;
}

function ChartPreview({ spec, uploaded }: { spec: VegaLiteSpec | null; uploaded: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (uploaded || !spec || !ref.current) return;
    let view: any;
    embed(ref.current, spec as any, { actions: false }).then((r) => { view = r.view; setErr(''); }).catch((e) => setErr(String(e.message ?? e)));
    return () => view?.finalize();
  }, [JSON.stringify(spec), uploaded]);
  if (uploaded) return <img className="preview" src={uploaded} alt="uploaded chart (r8)" />;
  return <>{err && <p className="error">{err}</p>}<div className="preview" ref={ref} /></>;
}

function DataTable({ rows }: { rows: Row[] }) {
  if (!rows.length) return null;
  const cols = Object.keys(rows[0]);
  return (
    <div className="scroll short"><table className="dense">
      <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.slice(0, 50).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}>{String(r[c] ?? '')}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

/** r8: render r5 off-screen and capture a PNG. */
async function captureImage(spec: VegaLiteSpec): Promise<string> {
  const div = document.createElement('div');
  const { view } = await embed(div, spec as any, { actions: false });
  const url = await view.toImageURL('png', 1.5);
  view.finalize();
  return url;
}

function fileToDataUrl(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
}

function parseCsv(text: string): Row[] {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const split = (l: string) => {
    const out: string[] = []; let cur = ''; let q = false;
    for (const ch of l) {
      if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur); return out.map((s) => s.trim());
  };
  const [head, ...body] = lines.map(split);
  return body.map((cells) => Object.fromEntries(head.map((h, i) => {
    const v = cells[i] ?? '';
    return [h, v !== '' && !isNaN(Number(v)) ? Number(v) : v];
  })));
}
