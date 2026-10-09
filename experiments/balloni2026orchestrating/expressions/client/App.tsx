import { useCallback, useEffect, useMemo, useState } from 'react';
import type { InpaintSettings, ModelName, Project, QuestionGraph, Answer, Round, Step, View } from '../shared/types.ts';
import { api, fileUrl, svgUrl } from './api.ts';
import { MaskCanvas } from './MaskCanvas.tsx';
import { Viewer3D } from './Viewer3D.tsx';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const scoreColor = (x: number) => (x >= 0.8 ? 'var(--good)' : x >= 0.5 ? 'var(--warn)' : 'var(--bad)');

export function App() {
  const [projectId, setProjectId] = useState<string | null>(() => new URLSearchParams(location.search).get('p'));
  const [project, setProject] = useState<Project | null>(null);
  const [projects, setProjects] = useState<{ id: string; createdAt: string; description: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const open = (id: string | null) => {
    setProjectId(id);
    setProject(null);
    history.replaceState(null, '', id ? `?p=${id}` : location.pathname);
  };

  useEffect(() => {
    api.list().then(setProjects).catch(() => {});
  }, [projectId]);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    try {
      setProject(await api.get(projectId));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const busy = !!project && (project.p1.status === 'running' || project.rounds.some((r) => r.status === 'running') || project.p3.status === 'running');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [busy, refresh]);

  const act = async (fn: () => Promise<Project>) => {
    setError(null);
    try {
      setProject(await fn());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="app">
      <header>
        <h1 onClick={() => open(null)}>System X</h1>
        <span className="muted">reference → multi-view → evaluate → repair → 3D</span>
        <div className="spacer" />
        <select value={projectId ?? ''} onChange={(e) => open(e.target.value || null)}>
          <option value="">+ New project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {new Date(p.createdAt).toLocaleString()} — {p.description.slice(0, 40)}
            </option>
          ))}
        </select>
      </header>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}
      {!projectId ? <Setup onCreated={(p) => (open(p.id), setProject(p))} onError={setError} /> : project ? <Workspace project={project} act={act} /> : <p className="muted pad">Loading…</p>}
    </div>
  );
}

// ---------------- Process 1 inputs: reference_image + description ----------------
function Setup({ onCreated, onError }: { onCreated: (p: Project) => void; onError: (e: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const [numViews, setNumViews] = useState(4);
  const [model, setModel] = useState<ModelName>('sonnet');
  const [submitting, setSubmitting] = useState(false);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  const submit = async () => {
    if (!file || !description.trim()) return;
    const f = new FormData();
    f.append('reference_image', file);
    f.append('description', description);
    f.append('numViews', String(numViews));
    f.append('model', model);
    setSubmitting(true);
    try {
      onCreated(await api.create(f));
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="setup card">
      <h2>New object</h2>
      <div className="setup-grid">
        <label
          className="dropzone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) setFile(f);
          }}
        >
          {preview ? <img src={preview} alt="reference" /> : <span>Drop a reference image here or click to choose (PNG, JPEG, WebP)</span>}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className="col">
          <label className="field">
            Description
            <textarea rows={6} value={description} placeholder="Describe the object: parts, colours, materials, what is on each side…" onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div className="row">
            <label className="field">
              Views
              <select value={numViews} onChange={(e) => setNumViews(+e.target.value)}>
                {[2, 3, 4, 6, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Model
              <select value={model} onChange={(e) => setModel(e.target.value as ModelName)}>
                <option value="haiku">haiku (fast)</option>
                <option value="sonnet">sonnet</option>
                <option value="opus">opus (best)</option>
              </select>
            </label>
          </div>
          <button className="primary" disabled={!file || !description.trim() || submitting} onClick={submit}>
            {submitting ? 'Starting…' : 'Generate views'}
          </button>
          <p className="muted small-text">
            Views are drawn as SVG illustrations, then checked against generated question graphs, scored, and per-view prompts are optimised. Expect a few minutes.
          </p>
        </div>
      </div>
    </section>
  );
}

function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="steps">
      {steps.map((s) => (
        <li key={s.key} className={s.status} title={s.error}>
          <span className="dot" />
          <span>
            {s.label} <code>{s.key.replace(/ (grid|views)$/, '')}</code>
          </span>
          <span className="muted">{s.status === 'running' ? '…' : s.ms ? `${(s.ms / 1000).toFixed(1)}s` : ''}</span>
          {s.error && <div className="step-error">{s.error}</div>}
        </li>
      ))}
    </ol>
  );
}

// ---------------- Main workspace ----------------
function Workspace({ project: p, act }: { project: Project; act: (fn: () => Promise<Project>) => Promise<void> }) {
  const [selected, setSelected] = useState<number[]>([]); // selected_views
  const [detail, setDetail] = useState<number | null>(null);
  const views = p.p1.views ?? [];
  const p1done = p.p1.status === 'done';
  const activeRound = [...p.rounds].reverse().find((r) => r.status === 'running' || r.status === 'review');
  const accepted = p.rounds.find((r) => r.id === p.acceptedRound);
  const editing = p1done && !activeRound;

  const toggle = (i: number) => editing && setSelected((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i].sort((a, b) => a - b)));

  return (
    <div className="workspace">
      <aside className="card">
        <h3>Input</h3>
        <img className="ref" src={fileUrl(p.id, p.referenceImageFile)} alt="reference" />
        <p className="desc">{p.description}</p>
        <p className="muted small-text">
          {p.numViews} views · {p.model}
        </p>
        <h3>Process 1 · generate &amp; evaluate</h3>
        <Steps steps={p.p1.steps} />
        {p.p1.status !== 'running' && (
          <button className="small" onClick={() => confirm('Regenerate all views? This discards edits.') && act(() => api.rerun(p.id))}>
            Regenerate views
          </button>
        )}
      </aside>

      <main>
        <section className="card">
          <div className="row">
            <h2>Views</h2>
            <span className="muted">{editing ? 'Click views to select them for repair. Low-scoring views are good candidates.' : ''}</span>
          </div>
          {!views.length && <p className="muted">{p.p1.status === 'error' ? 'Generation failed — see the step log.' : 'Generating views…'}</p>}
          <div className="view-grid">
            {views.map((v) => (
              <ViewCard key={v.index} p={p} v={v} selected={selected.includes(v.index)} onToggle={() => toggle(v.index)} onDetail={() => setDetail(detail === v.index ? null : v.index)} />
            ))}
          </div>
          {detail !== null && views[detail] && <ViewDetail p={p} i={detail} />}
        </section>

        {/* Kept mounted (hidden) during a round so "Refine again" returns to the same prompt and masks for modification. */}
        {p1done && selected.length > 0 && (
          <Editor
            key={selected.join(',')}
            hidden={!editing}
            p={p}
            selected={selected}
            onSubmit={(body) => act(() => api.startRound(p.id, body))}
          />
        )}

        {activeRound && <RoundView p={p} r={activeRound} act={act} />}

        {p.rounds.length > 0 && <History p={p} />}

        <section className="card">
          <h2>Process 3 · 3D object</h2>
          {!accepted ? (
            <p className="muted">Accept a repaired view set (views₂) to build a 3D object from it.</p>
          ) : (
            <>
              <div className="row">
                <span>
                  Using views from round {accepted.id}.
                </span>
                <button className="primary" disabled={p.p3.status === 'running'} onClick={() => act(() => api.reconstruct(p.id))}>
                  {p.p3.status === 'running' ? 'Reconstructing…' : p.p3.object3d ? 'Rebuild 3D' : 'Build 3D'}
                </button>
                <code>model_5 translate</code>
              </div>
              {p.p3.status === 'error' && <div className="error">{p.p3.error}</div>}
              {p.p3.object3d && p.p3.status !== 'running' && <Viewer3D object={p.p3.object3d} />}
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function ViewCard({ p, v, selected, onToggle, onDetail }: { p: Project; v: View; selected: boolean; onToggle: () => void; onDetail: () => void }) {
  const score = p.p1.scores?.[v.index];
  return (
    <div className={`view-card ${selected ? 'selected' : ''}`}>
      <img src={svgUrl(v.svg)} alt={v.label} onClick={onToggle} />
      <div className="view-meta">
        <strong>{v.label}</strong>
        <span className="muted">{v.azimuth}°</span>
        <div className="spacer" />
        {selected && <span className="badge">selected</span>}
      </div>
      {score !== undefined ? (
        <div className="score" title="Share of question-graph checks passed">
          <div className="bar">
            <div style={{ width: pct(score), background: scoreColor(score) }} />
          </div>
          <span>{pct(score)}</span>
        </div>
      ) : (
        <div className="score muted">scoring…</div>
      )}
      <button className="link" onClick={onDetail}>
        prompts &amp; checks
      </button>
    </div>
  );
}

/** view_prompt, question_graph with answers, meta_prompt, optimized_prompt for one view. */
function ViewDetail({ p, i }: { p: Project; i: number }) {
  const g = p.p1.questionGraphs?.[i];
  const a = p.p1.answers?.[i];
  return (
    <div className="view-detail">
      <h3>
        {p.p1.views![i].label} — evaluation trace
      </h3>
      <div className="detail-cols">
        <div>
          <h4>View prompt <code>view_prompts₁</code></h4>
          <p>{p.p1.viewPrompts?.[i] ?? '…'}</p>
          <h4>Optimised prompt <code>optimized_prompts₁</code></h4>
          <p>{p.p1.optimizedPrompts?.[i] ?? '…'}</p>
          {p.p1.metaPrompts?.[i] && (
            <details>
              <summary>Meta-prompt sent to the optimiser</summary>
              <pre>{p.p1.metaPrompts[i]}</pre>
            </details>
          )}
        </div>
        <div>
          <h4>Question graph <code>question_graphs₁</code> + answers</h4>
          {g ? <QuestionGraphView g={g} answers={a} /> : <p className="muted">…</p>}
        </div>
      </div>
    </div>
  );
}

function QuestionGraphView({ g, answers }: { g: QuestionGraph; answers?: Answer[] }) {
  // Depth-first outline: children are nested under their first parent.
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const n of g.nodes) {
    if (n.parents.length) children.set(n.parents[0], [...(children.get(n.parents[0]) ?? []), n.id]);
    else roots.push(n.id);
  }
  const idx = new Map(g.nodes.map((n, i) => [n.id, i]));
  const pass = new Map<string, boolean>();
  g.nodes.forEach((n, i) => pass.set(n.id, answers?.[i] === 'yes' && n.parents.every((x) => pass.get(x))));
  const render = (id: string): React.ReactNode => {
    const i = idx.get(id)!;
    const n = g.nodes[i];
    const ans = answers?.[i];
    const inherited = ans === 'yes' && !pass.get(id);
    return (
      <li key={id}>
        <span className={`ans ${ans ?? 'pending'} ${inherited ? 'inherited' : ''}`} title={inherited ? 'answered yes, but a parent failed' : ''}>
          {ans ?? '…'}
        </span>
        <span className="cat">{n.category}</span> {n.question}
        {n.parents.length > 1 && <span className="muted"> (also depends on {n.parents.slice(1).join(', ')})</span>}
        {children.get(id) && <ul>{children.get(id)!.map(render)}</ul>}
      </li>
    );
  };
  return <ul className="qgraph">{roots.map(render)}</ul>;
}

// ---------------- Process 2: human specify ----------------
function Editor({ p, selected, hidden, onSubmit }: { p: Project; selected: number[]; hidden: boolean; onSubmit: (b: { selectedViews: number[]; inpaintPrompt: string; masks: Record<number, string>; settings: InpaintSettings }) => Promise<void> }) {
  const views = p.p1.views!;
  const prefill = selected.map((i) => `[${views[i].label}] ${p.p1.optimizedPrompts?.[i] ?? ''}`).join('\n');
  const [prompt, setPrompt] = useState(prefill); // inpaint_prompt
  const [masks, setMasks] = useState<Record<number, string | null>>({}); // masks
  const [settings, setSettings] = useState<InpaintSettings>({ strength: 'moderate', crossViewConsistency: true, model: 'sonnet' }); // settings
  const missing = selected.filter((i) => !masks[i]);
  const [sending, setSending] = useState(false);

  return (
    <section className="card" style={hidden ? { display: 'none' } : undefined}>
      <div className="row">
        <h2>Process 2 · repair selected views</h2>
        <code>human specify</code>
      </div>
      <p className="muted">Paint over the regions to change. Selected views are edited together as one grid so the edits stay consistent.</p>
      <div className="mask-row">
        {selected.map((i) => (
          <MaskCanvas key={i} imageSrc={svgUrl(views[i].svg)} label={`${views[i].label} · ${pct(p.p1.scores?.[i] ?? 0)}`} onChange={(d) => setMasks((m) => ({ ...m, [i]: d }))} />
        ))}
      </div>
      <label className="field">
        Inpainting prompt <span className="muted">(prefilled from the optimised prompts)</span>
        <textarea rows={Math.min(8, 2 + selected.length * 2)} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </label>
      <div className="row settings">
        <label className="field">
          Strength
          <div className="seg">
            {(['subtle', 'moderate', 'strong'] as const).map((s) => (
              <button key={s} className={settings.strength === s ? 'active' : ''} onClick={() => setSettings({ ...settings, strength: s })}>
                {s}
              </button>
            ))}
          </div>
        </label>
        <label className="check">
          <input type="checkbox" checked={settings.crossViewConsistency} onChange={(e) => setSettings({ ...settings, crossViewConsistency: e.target.checked })} />
          keep edits consistent across views
        </label>
        <label className="field">
          Model
          <select value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value as ModelName })}>
            <option value="haiku">haiku</option>
            <option value="sonnet">sonnet</option>
            <option value="opus">opus</option>
          </select>
        </label>
        <div className="spacer" />
        <button
          className="primary"
          disabled={!!missing.length || !prompt.trim() || sending}
          title={missing.length ? 'Paint a mask on every selected view' : ''}
          onClick={async () => {
            setSending(true);
            await onSubmit({ selectedViews: selected, inpaintPrompt: prompt, masks: masks as Record<number, string>, settings });
            setSending(false);
          }}
        >
          Inpaint {selected.length} view{selected.length > 1 ? 's' : ''}
        </button>
      </div>
      {missing.length > 0 && <p className="muted small-text">Mask needed on: {missing.map((i) => views[i].label).join(', ')}</p>}
    </section>
  );
}

// ---------------- Process 2: progress + human evaluate ----------------
function RoundView({ p, r, act }: { p: Project; r: Round; act: (fn: () => Promise<Project>) => Promise<void> }) {
  const views1 = p.p1.views!;
  return (
    <section className="card round">
      <div className="row">
        <h2>Round {r.id}</h2>
        <span className="muted">
          {r.selectedViews.map((i) => views1[i].label).join(', ')} · {r.settings.strength} · {r.settings.model}
        </span>
      </div>
      <div className="round-cols">
        <Steps steps={r.steps} />
        <div className="grids">
          {r.imageGridFile && <Figure src={fileUrl(p.id, r.imageGridFile)} caption="image_grid₁" />}
          {r.gridMaskFile && <Figure src={fileUrl(p.id, r.gridMaskFile)} caption="grid_mask₁" />}
          {r.editedGridFile && <Figure src={fileUrl(p.id, r.editedGridFile)} caption="edited_grid₁ (before masking)" />}
        </div>
      </div>
      {r.status === 'review' && r.views2 && (
        <>
          <h3>Before / after <code>views₁ → views₂</code></h3>
          <div className="compare">
            {r.selectedViews.map((i) => (
              <div key={i} className="pair">
                <Figure src={svgUrl(views1[i].svg)} caption={`${views1[i].label} · before`} />
                <Figure src={svgUrl(r.views2![i].svg)} caption={`${views1[i].label} · after`} />
              </div>
            ))}
          </div>
          <h3>Full view set after edit</h3>
          <div className="strip">
            {r.views2.map((v) => (
              <img key={v.index} src={svgUrl(v.svg)} alt={v.label} className={r.selectedViews.includes(v.index) ? 'edited' : ''} />
            ))}
          </div>
          <div className="row decision">
            <code>human evaluate</code>
            <button className="primary" onClick={() => act(() => api.decide(p.id, r.id, 'accept'))}>
              Accept views
            </button>
            <button onClick={() => act(() => api.decide(p.id, r.id, 'refine'))}>Refine again</button>
            <span className="muted small-text">"Refine again" discards this result and returns to the original views, scores and optimised prompts.</span>
          </div>
        </>
      )}
    </section>
  );
}

function History({ p }: { p: Project }) {
  const past = p.rounds.filter((r) => r.status !== 'running' && r.status !== 'review');
  if (!past.length) return null;
  return (
    <section className="card">
      <h2>Rounds</h2>
      <table className="history">
        <tbody>
          {[...past].reverse().map((r) => (
            <tr key={r.id} className={r.status}>
              <td>#{r.id}</td>
              <td>
                <span className={`badge ${r.status}`}>{r.status}</span>
              </td>
              <td className="prompt-cell">{r.inpaintPrompt}</td>
              <td className="strip small">
                {r.views2
                  ? r.selectedViews.map((i) => <img key={i} src={svgUrl(r.views2![i].svg)} alt="" />)
                  : <span className="muted">{r.error}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Figure({ src, caption }: { src: string; caption: string }) {
  return (
    <figure>
      <img src={src} alt={caption} />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
