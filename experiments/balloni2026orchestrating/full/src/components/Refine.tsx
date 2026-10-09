// Process 2 — Score-guided image refinement (human specify, review of tool_2/model_4 results, human evaluate/modify).
import type { InpaintSettings, OptimizedPrompt, Score, View, Viewpoint } from '../../shared/types';
import { VIEWPOINT_SPECS } from '../../shared/types';
import { MaskCanvas } from './MaskCanvas';

export interface RefineResult {
  imageGrid: string;
  gridMask: string;
  editedGrid: string;
  editedViews: View[];
  views2: View[];
  settings: InpaintSettings;
}

export interface Round {
  n: number;
  selected: Viewpoint[];
  inpaintPrompt: string;
  settings: InpaintSettings;
  result: RefineResult;
  decision?: 'accept' | 'reject';
}

interface Props {
  views: View[];
  selected: Viewpoint[];
  scores: Score[];
  optimizedPrompts: OptimizedPrompt[];
  inpaintPrompt: string;
  setInpaintPrompt: (s: string) => void;
  maskStrokes: Partial<Record<Viewpoint, string>>;
  setMaskStroke: (vp: Viewpoint, s: string | undefined) => void;
  settings: InpaintSettings;
  setSettings: (s: InpaintSettings) => void;
  busy: boolean;
  pending?: Round; // result awaiting the human's decision
  rounds: Round[];
  onRun: () => void;
  onAccept: () => void;
  onReject: () => void;
  onAcceptWithoutEdits: () => void;
}

export function Refine(p: Props) {
  const lowest = [...p.scores].sort((a, b) => a.score - b.score).filter((s) => s.score < 1);

  if (p.pending) {
    const r = p.pending;
    return (
      <section className="panel">
        <h2>
          Review round {r.n} <span className="muted small">[human evaluate]</span>
        </h2>
        <p className="muted small">“{r.inpaintPrompt}” · strength {r.settings.strength} · steps {r.settings.steps} · feather {r.settings.feather}px</p>
        <div className="before-after">
          {r.result.editedViews.map((ev) => (
            <div key={ev.viewpoint} className="ba-item">
              <div className="ba-label">{VIEWPOINT_SPECS[ev.viewpoint].label}</div>
              <div className="ba-pair">
                <figure>
                  <img src={p.views.find((v) => v.viewpoint === ev.viewpoint)!.png} alt="before" />
                  <figcaption>Before</figcaption>
                </figure>
                <figure>
                  <img src={ev.png} alt="after" />
                  <figcaption>After</figcaption>
                </figure>
              </div>
            </div>
          ))}
        </div>
        <details className="pipeline">
          <summary>Grid pipeline (tool_2 compose → model_4 modify → tool_2 decompose)</summary>
          <div className="grid-row">
            <figure>
              <img src={r.result.imageGrid} alt="image grid" />
              <figcaption>image_grid</figcaption>
            </figure>
            <figure>
              <img src={r.result.gridMask} alt="grid mask" />
              <figcaption>grid_mask</figcaption>
            </figure>
            <figure>
              <img src={r.result.editedGrid} alt="edited grid" />
              <figcaption>edited_grid</figcaption>
            </figure>
          </div>
        </details>
        <h3 className="small">All six views after this round (views_2)</h3>
        <div className="strip">
          {r.result.views2.map((v) => (
            <img key={v.viewpoint} src={v.png} alt={v.viewpoint} title={VIEWPOINT_SPECS[v.viewpoint].label} />
          ))}
        </div>
        <div className="actions">
          <button className="primary" onClick={p.onAccept}>
            Accept views → reconstruct 3D
          </button>
          <button onClick={p.onReject}>Reject · adjust masks / prompt / settings and retry</button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel">
      <h2>
        Refine views <span className="muted small">[human select · human specify]</span>
      </h2>
      {!p.selected.length ? (
        <p className="muted">
          Click the views you want to fix in the grid above.
          {lowest.length > 0 && (
            <>
              {' '}
              Lowest scores: {lowest.map((s) => `${VIEWPOINT_SPECS[s.viewpoint].label} (${Math.round(s.score * 100)}%)`).join(', ')}.
            </>
          )}
        </p>
      ) : (
        <>
          <p className="muted small">Paint over the regions to change on each selected view.</p>
          <div className="masks">
            {p.selected.map((vp) => (
              <div key={vp}>
                <div className="ba-label">{VIEWPOINT_SPECS[vp].label}</div>
                <MaskCanvas image={p.views.find((v) => v.viewpoint === vp)!.png} strokes={p.maskStrokes[vp]} onChange={(s) => p.setMaskStroke(vp, s)} />
              </div>
            ))}
          </div>
          <label className="field">
            <span>What should change in the masked regions?</span>
            <textarea rows={3} value={p.inpaintPrompt} onChange={(e) => p.setInpaintPrompt(e.target.value)} placeholder="e.g. add the red handle on the right side" />
          </label>
          {p.optimizedPrompts.some((o) => p.selected.includes(o.viewpoint)) && (
            <div className="suggestions">
              <span className="small muted">Use optimized prompt:</span>
              {p.optimizedPrompts
                .filter((o) => p.selected.includes(o.viewpoint))
                .map((o) => (
                  <button key={o.viewpoint} className="chip" title={o.prompt} onClick={() => p.setInpaintPrompt(o.prompt)}>
                    {VIEWPOINT_SPECS[o.viewpoint].label}
                  </button>
                ))}
            </div>
          )}
          <details className="settings">
            <summary>Inpainting settings</summary>
            <label>
              Strength {p.settings.strength.toFixed(2)}
              <input type="range" min={0.1} max={1} step={0.05} value={p.settings.strength} onChange={(e) => p.setSettings({ ...p.settings, strength: +e.target.value })} />
            </label>
            <label>
              Steps (passes) {p.settings.steps}
              <input type="range" min={1} max={3} step={1} value={p.settings.steps} onChange={(e) => p.setSettings({ ...p.settings, steps: +e.target.value })} />
            </label>
            <label>
              Mask feather {p.settings.feather}px
              <input type="range" min={0} max={24} step={1} value={p.settings.feather} onChange={(e) => p.setSettings({ ...p.settings, feather: +e.target.value })} />
            </label>
          </details>
          <div className="actions">
            <button
              className="primary"
              disabled={p.busy || !p.inpaintPrompt.trim() || !p.selected.some((vp) => p.maskStrokes[vp])}
              onClick={p.onRun}
            >
              {p.busy ? 'Inpainting…' : `Inpaint ${p.selected.length} view${p.selected.length > 1 ? 's' : ''}`}
            </button>
            {!p.selected.some((vp) => p.maskStrokes[vp]) && <span className="small muted">Draw a mask first.</span>}
          </div>
        </>
      )}
      <div className="actions sep">
        <button onClick={p.onAcceptWithoutEdits} disabled={p.busy}>
          Views look good · accept as they are → reconstruct 3D
        </button>
      </div>
      {p.rounds.length > 0 && (
        <details className="history">
          <summary>Earlier rounds ({p.rounds.length})</summary>
          {p.rounds.map((r) => (
            <div key={r.n} className="round">
              <span className="small">
                #{r.n} {r.decision === 'reject' ? 'rejected' : r.decision} — “{r.inpaintPrompt}”
              </span>
              <div className="strip small-strip">
                {r.result.editedViews.map((v) => (
                  <img key={v.viewpoint} src={v.png} alt={v.viewpoint} title={VIEWPOINT_SPECS[v.viewpoint].label} />
                ))}
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
