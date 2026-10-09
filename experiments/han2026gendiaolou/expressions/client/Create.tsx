import { useEffect, useState } from 'react';
import { api, svgUrl } from './api';
import { Skeleton } from './Explore';
import type {
  AuthenticityRule, CategoryDescription, GeneratedImage, RevisedPrompt, SceneSettings, SynthesisRequest,
} from '../shared/types';

interface CreationContext {
  authenticityRules: AuthenticityRule[];
  sceneSettingOptions: Record<keyof SceneSettings, string[]>;
  defaultSettings: SceneSettings;
  diaolouRendering: { id: string; svg: string };
}

/** One round of process 3 (rounds are kept so earlier ones can be revisited). */
interface Round {
  settings: SceneSettings;            // scene_settings_1
  idea: string;                       // idea_1
  categoryDescriptions?: CategoryDescription[]; // category_descriptions_1*
  draftPrompt?: string;               // draft_prompt_1
  promptVersions: RevisedPrompt[];    // prompt_1 after each authenticity pass (process 3 + process 4 loops)
  synthesisRequest?: SynthesisRequest; // synthesis_request_1
  images?: GeneratedImage[];          // images_1*
}

type Busy = '' | 'match' | 'expand' | 'modify' | 'compose' | 'render';

const SETTING_LABELS: Record<keyof SceneSettings, string> = {
  era: 'Era', season: 'Season', timeOfDay: 'Time of day', weather: 'Weather', style: 'Style', viewpoint: 'Viewpoint',
};
const STORAGE_KEY = 'diaolou-studio-rounds';

export function Create({ onSaved }: { onSaved: () => void }) {
  const [ctx, setCtx] = useState<CreationContext | null>(null);
  const [rounds, setRounds] = useState<Round[]>(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]'); } catch { return []; }
  });
  const [current, setCurrent] = useState<number>(-1);
  // working inputs for the next round (human select / specify)
  const [settings, setSettings] = useState<SceneSettings | null>(null);
  const [idea, setIdea] = useState('');
  // prompt_2: the human's edit of prompt_1 (process 4)
  const [editedPrompt, setEditedPrompt] = useState('');
  const [count, setCount] = useState(3);
  const [busy, setBusy] = useState<Busy>('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Record<string, boolean>>({});

  useEffect(() => {
    api<CreationContext>('/api/creation-context').then((c) => {
      setCtx(c);
      setSettings((s) => s ?? c.defaultSettings);
    }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(rounds.slice(-12))); } catch { /* quota */ }
  }, [rounds]);

  const round = current >= 0 ? rounds[current] : undefined;
  const prompt = round?.promptVersions.at(-1);
  useEffect(() => { setEditedPrompt(prompt?.prompt ?? ''); }, [prompt]);

  const update = (i: number, patch: Partial<Round>) =>
    setRounds((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function step<T>(b: Busy, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(b); setError('');
    try { return await fn(); } catch (e) { setError((e as Error).message); return undefined; } finally { setBusy(''); }
  }

  /** model_1 match → model_1 expand → model_1 modify, chained (no human step between them). */
  async function developPrompt() {
    if (!settings || idea.trim().length < 3) return;
    const r: Round = { settings, idea: idea.trim(), promptVersions: [] };
    const i = rounds.length;
    setRounds((rs) => [...rs, r]);
    setCurrent(i);
    const m = await step('match', () => api<{ categoryDescriptions: CategoryDescription[] }>('/api/create/match', { settings, idea: r.idea }));
    if (!m) return;
    update(i, { categoryDescriptions: m.categoryDescriptions });
    const ex = await step('expand', () => api<{ draftPrompt: string }>('/api/create/expand', { settings, idea: r.idea, categoryDescriptions: m.categoryDescriptions }));
    if (!ex) return;
    update(i, { draftPrompt: ex.draftPrompt });
    const mod = await step('modify', () => api<RevisedPrompt>('/api/create/modify', { settings, draftPrompt: ex.draftPrompt }));
    if (mod) update(i, { promptVersions: [mod] });
  }

  /** Process 4: human modify (prompt_2) → model_1 modify → prompt_1. */
  async function recheckPrompt() {
    if (!round) return;
    const i = current;
    const mod = await step('modify', () => api<RevisedPrompt>('/api/create/modify', { settings: round.settings, draftPrompt: editedPrompt }));
    if (mod) update(i, { promptVersions: [...round.promptVersions, mod] });
  }

  /** human select (confirmation_1) → tool_2 compose → model_2 modify. */
  async function confirmAndRender() {
    if (!round || !prompt) return;
    const i = current;
    const req = await step('compose', () => api<SynthesisRequest>('/api/create/compose', { settings: round.settings, prompt: prompt.prompt, count, confirmed: true }));
    if (!req) return;
    update(i, { synthesisRequest: req, images: undefined });
    const out = await step('render', () => api<{ images: GeneratedImage[] }>('/api/create/render', req));
    if (out) update(i, { images: out.images });
  }

  /** human modify → back to the idea state; earlier rounds stay in the history. */
  function reviseIdea() {
    if (round) { setSettings(round.settings); setIdea(round.idea); }
    setCurrent(-1);
  }

  /** Process 5: human select → saved_image_1. */
  async function saveImage(img: GeneratedImage) {
    if (!round || !round.synthesisRequest) return;
    const ok = await step('', () => api('/api/gallery', { ...img, prompt: round.synthesisRequest!.prompt, settings: round.settings }));
    if (ok) { setSaved((s) => ({ ...s, [img.id]: true })); onSaved(); }
  }

  if (!ctx || !settings) return <div className="panel">{error ? <div className="error">{error}</div> : <Skeleton />}</div>;

  const edited = !!prompt && editedPrompt.trim() !== prompt.prompt.trim();
  const canConfirm = !!prompt && !edited && prompt.violations.length === 0 && !busy;

  return (
    <div className="create">
      {/* Left: fixed context — diaolou_rendering_1 + authenticity_rules_1 */}
      <aside className="panel context">
        <h3>Base rendering</h3>
        <img className="rendering" src={svgUrl(ctx.diaolouRendering.svg)} alt="Diaolou rendering" />
        <p className="muted small">This tower is placed unaltered into every image; only its position, size and light change.</p>
        <h3 className="mt">Authenticity rules</h3>
        <ul className="rules">
          {ctx.authenticityRules.map((r) => (
            <li key={r.id}><b>{r.id} · {r.aspect}</b><span>{r.rule}</span></li>
          ))}
        </ul>
      </aside>

      <section className="panel workspace">
        {current === -1 || !round ? (
          <>
            <h2>Imagine a scene</h2>
            <div className="settings">
              {(Object.keys(ctx.sceneSettingOptions) as (keyof SceneSettings)[]).map((k) => (
                <div className="setting" key={k}>
                  <label>{SETTING_LABELS[k]}</label>
                  <div className="chips">
                    {ctx.sceneSettingOptions[k].map((v) => (
                      <button key={v} className={settings[k] === v ? 'chip active' : 'chip'} onClick={() => setSettings({ ...settings, [k]: v })}>{v}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <label className="field-label">Your idea</label>
            <textarea className="idea" rows={3} value={idea} placeholder="e.g. Children flying kites in the paddy fields while the family returns from Hong Kong"
              onChange={(e) => setIdea(e.target.value)} />
            <button className="primary" disabled={idea.trim().length < 3 || !!busy} onClick={developPrompt}>Develop prompt</button>
          </>
        ) : (
          <>
            <div className="round-head">
              <h2>Round {current + 1}</h2>
              <button className="ghost" disabled={!!busy} onClick={reviseIdea}>↺ Revise idea</button>
            </div>
            <div className="idea-summary">
              <div><b>Idea:</b> {round.idea}</div>
              <div className="tags">{Object.values(round.settings).map((v) => <span key={v} className="tag">{v}</span>)}</div>
            </div>

            <Stage title="1 · Matched descriptions" loading={busy === 'match'} done={!!round.categoryDescriptions}>
              <div className="cards">
                {round.categoryDescriptions?.map((c) => (
                  <div className="card" key={c.category}><div className="card-title">{c.category}</div><div>{c.description}</div></div>
                ))}
              </div>
            </Stage>

            <Stage title="2 · Draft prompt" loading={busy === 'expand'} done={!!round.draftPrompt}>
              <p className="draft">{round.draftPrompt}</p>
            </Stage>

            <Stage title="3 · Authenticity-checked prompt" loading={busy === 'modify'} done={!!prompt}>
              {prompt && (
                <>
                  <textarea className="prompt-edit" rows={6} value={editedPrompt} onChange={(e) => setEditedPrompt(e.target.value)} disabled={!!busy} />
                  {prompt.changes.length > 0 && (
                    <ul className="changes">
                      {prompt.changes.map((c, k) => <li key={k}><span className="rule-tag">{c.ruleId}</span>{c.note}</li>)}
                    </ul>
                  )}
                  {prompt.changes.length === 0 && <div className="muted small">No changes were needed to satisfy the rules.</div>}
                  {prompt.violations.length > 0 && <div className="error">Still violates: {prompt.violations.join('; ')}. Edit the prompt and re-check.</div>}
                  {round.promptVersions.length > 1 && (
                    <details className="versions">
                      <summary>{round.promptVersions.length - 1} earlier version(s)</summary>
                      {round.promptVersions.slice(0, -1).map((v, k) => <p key={k} className="muted small">v{k + 1}: {v.prompt}</p>)}
                    </details>
                  )}
                  <div className="row">
                    <button className="ghost" disabled={!edited || !!busy} onClick={recheckPrompt}>Re-check my edit</button>
                    <span className="spacer" />
                    <label className="small muted">Images
                      <select value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={!!busy}>
                        {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
                      </select>
                    </label>
                    <button className="primary" disabled={!canConfirm} onClick={confirmAndRender} title={edited ? 'Re-check your edit first' : ''}>
                      Confirm & render
                    </button>
                  </div>
                </>
              )}
            </Stage>

            {(round.synthesisRequest || busy === 'compose') && (
              <Stage title="4 · Images" loading={busy === 'render' || busy === 'compose'} done={!!round.images}>
                {round.synthesisRequest && (
                  <details className="request"><summary>Synthesis request</summary><pre>{JSON.stringify(round.synthesisRequest, null, 2)}</pre></details>
                )}
                <div className="image-grid">
                  {busy === 'render'
                    ? round.synthesisRequest?.seeds.map((s) => <div key={s} className="image-placeholder">Painting…</div>)
                    : round.images?.map((img) => (
                      <figure key={img.id} className="gen-image">
                        <img src={svgUrl(img.svg)} alt={img.title} />
                        <figcaption>
                          <b>{img.title}</b><span>{img.caption}</span>
                          <button className={saved[img.id] ? 'ghost' : 'primary small-btn'} disabled={saved[img.id]} onClick={() => saveImage(img)}>
                            {saved[img.id] ? 'Saved ✓' : 'Save to gallery'}
                          </button>
                        </figcaption>
                      </figure>
                    ))}
                </div>
                {round.images && (
                  <div className="row">
                    <button className="ghost" disabled={!!busy} onClick={confirmAndRender}>Render again</button>
                    <button className="ghost" disabled={!!busy} onClick={reviseIdea}>↺ Revise idea</button>
                  </div>
                )}
              </Stage>
            )}
          </>
        )}
        {error && <div className="error">{error}</div>}
      </section>

      <aside className="panel rounds">
        <h3>Rounds</h3>
        {rounds.length === 0 && <p className="muted small">Each idea you develop is kept here.</p>}
        {rounds.map((r, i) => (
          <button key={i} className={i === current ? 'round-item active' : 'round-item'} onClick={() => !busy && setCurrent(i)}>
            {r.images?.[0] ? <img src={svgUrl(r.images[0].svg)} alt="" /> : <div className="round-noimg">{i + 1}</div>}
            <span>{r.idea}</span>
          </button>
        ))}
        {rounds.length > 0 && <button className="ghost small-btn" disabled={!!busy} onClick={() => { setRounds([]); setCurrent(-1); }}>Clear rounds</button>}
      </aside>
    </div>
  );
}

function Stage({ title, loading, done, children }: { title: string; loading: boolean; done: boolean; children: React.ReactNode }) {
  if (!loading && !done) return null;
  return (
    <div className="stage">
      <div className="stage-title">{title}{loading && <span className="spinner" />}</div>
      {loading && !done ? <Skeleton lines={3} /> : children}
    </div>
  );
}
