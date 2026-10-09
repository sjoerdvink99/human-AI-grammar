import { useState } from 'react';
import type { AppState } from '../../shared/types';
import { api, criterionColor } from '../api';

interface Props {
  state: AppState;
  run: (p: Promise<AppState>) => Promise<AppState | undefined>;
  onStartGrading: () => void;
}

const readFiles = (files: FileList | null) =>
  Promise.all([...(files ?? [])].map(async (f) => ({ name: f.name.replace(/\.(txt|md)$/i, ''), text: await f.text() })));

/** Upload of rubric_1, essays_1*, learning_materials_1*, and the trigger for process 1. */
export default function SetupView({ state, run, onStartGrading }: Props) {
  const [rubricText, setRubricText] = useState('');
  const busy = state.mapping.status === 'decomposing' || state.mapping.status === 'extracting';
  const mappedEssays = new Set(state.evidenceSpans.map((s) => s.essayId));
  const unmapped = state.essays.filter((e) => !mappedEssays.has(e.id)).length;

  return (
    <div className="setup">
      <section className="card">
        <h2>Start</h2>
        <p className="muted">Upload a rubric and student essays, or load the bundled demo set (6 argumentative essays).</p>
        <div className="row">
          <button onClick={() => run(api.sample())} disabled={busy}>
            Load demo data
          </button>
          <button className="ghost" onClick={() => confirm('Remove all essays, rubric, scores and feedback?') && run(api.reset())} disabled={busy}>
            Clear everything
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Rubric</h2>
        {state.rubric ? (
          <div className="rubric-summary">
            <strong>{state.rubric.title}</strong>
            <ul>
              {state.rubric.criteria.map((c) => (
                <li key={c.id}>
                  <span className="dot" style={{ background: criterionColor(state, c.id) }} /> {c.name}{' '}
                  <span className="muted">(max {c.maxPoints}, {c.levels.length} levels)</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="muted">No rubric yet.</p>
        )}
        <details>
          <summary>{state.rubric ? 'Replace rubric' : 'Add rubric'}</summary>
          <p className="muted small">
            JSON (<code>{'{title, criteria:[{name, description, maxPoints, levels:[{points,label,descriptor}]}]}'}</code>) or text:
            <code>## Criterion | max</code>, description lines, <code>- 4 Excellent: descriptor</code>.
          </p>
          <input
            type="file"
            accept=".json,.md,.txt"
            onChange={async (e) => {
              const [f] = await readFiles(e.target.files);
              if (f) setRubricText(f.text);
            }}
          />
          <textarea rows={8} value={rubricText} onChange={(e) => setRubricText(e.target.value)} placeholder="# My rubric&#10;## Thesis | 4&#10;States a clear position.&#10;- 4 Excellent: …" />
          <button disabled={!rubricText.trim() || busy} onClick={async () => (await run(api.upload({ rubricText }))) && setRubricText('')}>
            Save rubric
          </button>
        </details>
      </section>

      <section className="card">
        <h2>Essays ({state.essays.length})</h2>
        <label className="file-label">
          Upload essays (.txt / .md, one file per student):
          <input
            type="file"
            multiple
            accept=".txt,.md"
            onChange={async (e) => {
              const files = await readFiles(e.target.files);
              run(api.upload({ essays: files.map((f) => ({ title: f.name, text: f.text })) }));
              e.target.value = '';
            }}
          />
        </label>
        <ul className="essay-setup-list">
          {state.essays.map((e) => (
            <li key={e.id}>
              <span>
                {e.title} <span className="muted">· {e.student} · {e.sentences.length} sentences</span>
                {mappedEssays.has(e.id) && <span className="pill ok">mapped</span>}
              </span>
              <button className="ghost small" disabled={busy} onClick={() => run(api.deleteEssay(e.id))}>
                remove
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Learning materials ({state.materials.length}) <span className="muted small">optional</span></h2>
        <p className="muted small">Used to ground feedback suggestions via retrieval.</p>
        <input
          type="file"
          multiple
          accept=".txt,.md"
          onChange={async (e) => {
            run(api.upload({ materials: await readFiles(e.target.files) }));
            e.target.value = '';
          }}
        />
        <ul>
          {state.materials.map((m) => (
            <li key={m.id}>
              {m.name} <span className="muted">· {m.text.split(/\s+/).length} words</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card highlight">
        <h2>Map rubric to essay evidence</h2>
        <p className="muted">
          The language model breaks each criterion into guiding questions, then finds the sentences in every essay that address
          each question.
        </p>
        {state.considerations.length > 0 && (
          <p className="small">
            {state.considerations.length} guiding questions · {state.evidenceSpans.length} evidence sentences across {mappedEssays.size} essays
          </p>
        )}
        {state.mapping.status === 'error' && <p className="error-text">Mapping failed: {state.mapping.error}</p>}
        {busy && (
          <p className="spinner-text">
            <span className="spinner" />
            {state.mapping.status === 'decomposing' ? 'Deriving guiding questions from the rubric…' : `Extracting evidence: ${state.mapping.done}/${state.mapping.total} essays`}
          </p>
        )}
        <div className="row">
          <button disabled={busy || !state.rubric || state.essays.length === 0} onClick={() => run(api.map(false))}>
            {state.considerations.length === 0 ? 'Run mapping' : unmapped > 0 ? `Map ${unmapped} new essay(s)` : 'Re-run extraction'}
          </button>
          {state.considerations.length > 0 && (
            <button className="ghost" disabled={busy} onClick={() => run(api.map(true))}>
              Regenerate guiding questions
            </button>
          )}
          <button className="primary" disabled={busy || state.considerations.length === 0} onClick={onStartGrading}>
            Start grading →
          </button>
        </div>
      </section>
    </div>
  );
}
