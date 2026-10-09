import { useMemo, useState } from 'react';
import { composePrompt, extractPrompts } from '../../shared/promptTools.ts';
import { renderLayout } from '../../shared/renderLayout.ts';
import { STYLES, type Layout, type Point, type RectSelection, type Style, type SvgImage } from '../../shared/types.ts';
import { api } from './api.ts';
import { DragPointEditor, RegionSelector, SvgView } from './ImageViews.tsx';
import { LayoutCanvas } from './LayoutCanvas.tsx';
import { VoiceInput } from './VoiceInput.tsx';

type Tab = 'create' | 'region' | 'drag' | 'layout';
const EMPTY_LAYOUT: Layout = { width: 640, height: 480, objects: [] };

export default function App() {
  const [tab, setTab] = useState<Tab>('create');

  // ---- Process 1 state ----
  const [layout, setLayout] = useState<Layout>(EMPTY_LAYOUT); // r2 (current version)
  const layoutImage = useMemo(() => renderLayout(layout), [layout]); // r3 = tool_1 translate(r2)
  const [audioUrl, setAudioUrl] = useState<string | null>(null); // r4
  const [transcript, setTranscript] = useState(''); // r5
  const [style, setStyle] = useState<Style | null>(null); // r6

  // tool_3 extract -> r7, r8*, r9*   (runs once r5 and r6 exist)
  const extracted = useMemo(
    () => (style && transcript.trim() ? extractPrompts(layout, transcript, style) : null),
    [layout, transcript, style],
  );
  // tool_3 compose -> r10, r11
  const composed = useMemo(() => (extracted && style ? composePrompt(layout, extracted, style) : null), [layout, extracted, style]);

  const [base, setBase] = useState<SvgImage | null>(null); // r12
  const [variants, setVariants] = useState<SvgImage[]>([]); // r13*
  const [chosen, setChosen] = useState<SvgImage | null>(null); // r14
  const [layoutAtChoice, setLayoutAtChoice] = useState<Layout | null>(null); // r2_1 frozen when r14 is chosen
  const [genStatus, setGenStatus] = useState<'idle' | 'base' | 'variants'>('idle');
  const [genError, setGenError] = useState<string | null>(null);

  const generate = async () => {
    if (!composed || !extracted) return;
    setGenError(null);
    setBase(null);
    setVariants([]);
    try {
      setGenStatus('base');
      const b = await api.generate({ layout, finalPrompt: composed.finalPrompt, objectPrompts: extracted.objectPrompts, regions: extracted.regions, params: composed.params });
      setBase(b);
      setGenStatus('variants');
      const v = await api.variants({ base: b, objectPrompts: extracted.objectPrompts, regions: extracted.regions, params: composed.params });
      setVariants(v);
    } catch (e) {
      setGenError(e instanceof Error ? e.message : String(e));
    } finally {
      setGenStatus('idle');
    }
  };

  const choose = (img: SvgImage) => {
    setChosen(img);
    setLayoutAtChoice(layout);
    setRegion(null);
    setHandles([]);
    setTargets([]);
    setDragStep('handles');
  };

  // ---- Process 2 state ----
  const [region, setRegion] = useState<RectSelection | null>(null); // r15
  const [instruction, setInstruction] = useState(''); // r16
  const [regionResults, setRegionResults] = useState<SvgImage[]>([]); // r17 (one per run, newest first)
  const [regionBusy, setRegionBusy] = useState(false);
  const [regionError, setRegionError] = useState<string | null>(null);
  const runRegionEdit = async () => {
    if (!chosen || !region) return;
    setRegionBusy(true);
    setRegionError(null);
    try {
      const r = await api.regionEdit({ image: chosen, region, instruction });
      setRegionResults((rs) => [r, ...rs]);
    } catch (e) {
      setRegionError(e instanceof Error ? e.message : String(e));
    } finally {
      setRegionBusy(false);
    }
  };

  // ---- Process 3 state ----
  const [handles, setHandles] = useState<Point[]>([]); // r18*
  const [targets, setTargets] = useState<Point[]>([]); // r19*
  const [dragStep, setDragStep] = useState<'handles' | 'targets'>('handles');
  const [dragResults, setDragResults] = useState<SvgImage[]>([]); // r20
  const [dragBusy, setDragBusy] = useState(false);
  const [dragError, setDragError] = useState<string | null>(null);
  const runDragEdit = async () => {
    if (!chosen) return;
    setDragBusy(true);
    setDragError(null);
    try {
      const r = await api.dragEdit({ image: chosen, handles, targets });
      setDragResults((rs) => [r, ...rs]);
    } catch (e) {
      setDragError(e instanceof Error ? e.message : String(e));
    } finally {
      setDragBusy(false);
    }
  };
  const targetsMoved = targets.some((t, i) => Math.hypot(t.x - handles[i].x, t.y - handles[i].y) > 2);

  const missing = [
    !layout.objects.length && 'place at least one object',
    !transcript.trim() && 'record a description',
    !style && 'pick a style',
  ].filter(Boolean);

  return (
    <div className="app">
      <header>
        <h1>System X · Scene Composer</h1>
        <nav>
          <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
            1 · Compose &amp; generate
          </button>
          <button className={tab === 'region' ? 'active' : ''} disabled={!chosen} onClick={() => setTab('region')}>
            2 · Region edit
          </button>
          <button className={tab === 'drag' ? 'active' : ''} disabled={!chosen} onClick={() => setTab('drag')}>
            3 · Drag edit
          </button>
          <button className={tab === 'layout' ? 'active' : ''} disabled={!chosen} onClick={() => setTab('layout')}>
            4 · Layout edit
          </button>
        </nav>
      </header>

      {tab === 'create' && (
        <main className="grid-create">
          <section className="card">
            <h2>Compose layout</h2>
            <LayoutCanvas layout={layout} onChange={setLayout} />
          </section>

          <section className="card">
            <h2>Describe</h2>
            <div className="sub">Layout preview</div>
            <SvgView image={layoutImage} className="thumb" />
            <div className="sub">Voice description</div>
            <VoiceInput audioUrl={audioUrl} onAudio={setAudioUrl} transcript={transcript} onTranscript={setTranscript} />
            <div className="sub">Style</div>
            <div className="styles" role="radiogroup">
              {STYLES.map((s) => (
                <button key={s} role="radio" aria-checked={style === s} className={style === s ? 'active' : ''} onClick={() => setStyle(s)}>
                  {s}
                </button>
              ))}
            </div>

            {extracted && composed && (
              <details className="breakdown" open>
                <summary>Prompt breakdown</summary>
                <div className="kv">
                  <b>Global prompt</b>
                  <span>{extracted.globalPrompt}</span>
                </div>
                <div className="kv">
                  <b>Objects</b>
                  <ul>
                    {extracted.objectPrompts.map((op, i) => (
                      <li key={op.objectId}>
                        {op.text}{' '}
                        <span className="muted small">
                          [{extracted.regions[i].x},{extracted.regions[i].y} {extracted.regions[i].w}×{extracted.regions[i].h}]
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="params">
                  <Param label="seed" value={composed.params.seed} />
                  <Param label="layout adherence" value={composed.params.layoutAdherence} bar={composed.params.layoutAdherence} />
                  <Param label="detail" value={`${composed.params.detail}/5`} bar={composed.params.detail / 5} />
                  <Param label="variants" value={composed.params.variantCount} />
                  <Param label="canvas" value={`${composed.params.width}×${composed.params.height}`} />
                </div>
                <details>
                  <summary className="small">Final prompt</summary>
                  <pre>{composed.finalPrompt}</pre>
                </details>
              </details>
            )}

            <button className="primary big" disabled={!composed || !layout.objects.length || genStatus !== 'idle'} onClick={generate}>
              {genStatus === 'base' ? 'Generating image…' : genStatus === 'variants' ? 'Making variants…' : base ? 'Generate again' : 'Generate'}
            </button>
            {missing.length > 0 && <div className="muted small">To generate: {missing.join(', ')}.</div>}
            {genError && <div className="error">{genError}</div>}
          </section>

          <section className="card">
            <h2>Results</h2>
            {genStatus === 'idle' && !base && <div className="muted">Generated images appear here.</div>}
            {genStatus === 'base' && <div className="loading">model_1 is painting the scene… (can take a minute)</div>}
            {base && variants.length === 0 && (
              <>
                <div className="sub">Base image</div>
                <SvgView image={base} />
              </>
            )}
            {genStatus === 'variants' && <div className="loading">model_2 is producing variants…</div>}
            {variants.length > 0 && (
              <>
                <div className="sub">Pick one variant</div>
                <div className="gallery">
                  {variants.map((v) => (
                    <figure key={v.id}>
                      <SvgView image={v} selected={chosen?.id === v.id} onClick={() => choose(v)} />
                      <figcaption>{v.note}</figcaption>
                    </figure>
                  ))}
                </div>
              </>
            )}
            {chosen && (
              <div className="chosen-hint">
                Chosen image ready. Continue with <a onClick={() => setTab('region')}>region edit</a>, <a onClick={() => setTab('drag')}>drag edit</a> or{' '}
                <a onClick={() => setTab('layout')}>layout edit</a>.
              </div>
            )}
          </section>
        </main>
      )}

      {tab === 'region' && chosen && (
        <main className="grid-edit">
          <section className="card">
            <h2>Select a region and describe the change</h2>
            <RegionSelector image={chosen} region={region} onRegion={setRegion} />
            <div className="row">
              <input
                className="grow"
                placeholder="e.g. make the house red with a chimney"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && region && region.w > 2 && instruction.trim() && !regionBusy && runRegionEdit()}
              />
              <button className="primary" disabled={!region || region.w < 2 || !instruction.trim() || regionBusy} onClick={runRegionEdit}>
                {regionBusy ? 'Editing…' : 'Apply to region'}
              </button>
            </div>
            {!region?.w && <div className="muted small">Drag on the image to select a region.</div>}
            {regionError && <div className="error">{regionError}</div>}
          </section>
          <ResultList title="Region edit results" items={regionResults} busy={regionBusy} />
        </main>
      )}

      {tab === 'drag' && chosen && (
        <main className="grid-edit">
          <section className="card">
            <h2>{dragStep === 'handles' ? 'Click to place handle points' : 'Drag each blue marker to its target'}</h2>
            <DragPointEditor image={chosen} step={dragStep} handles={handles} targets={targets} onHandles={setHandles} onTargets={setTargets} />
            <div className="row">
              {dragStep === 'handles' ? (
                <>
                  <button
                    className="primary"
                    disabled={!handles.length}
                    onClick={() => {
                      setTargets(handles.map((h) => ({ ...h })));
                      setDragStep('targets');
                    }}
                  >
                    Next: set targets →
                  </button>
                  <button disabled={!handles.length} onClick={() => setHandles(handles.slice(0, -1))}>
                    Undo point
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => setDragStep('handles')}>← Back to handles</button>
                  <button className="primary" disabled={!targetsMoved || dragBusy} onClick={runDragEdit}>
                    {dragBusy ? 'Editing…' : 'Apply drag'}
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  setHandles([]);
                  setTargets([]);
                  setDragStep('handles');
                }}
              >
                Clear
              </button>
            </div>
            {dragError && <div className="error">{dragError}</div>}
          </section>
          <ResultList title="Drag edit results" items={dragResults} busy={dragBusy} />
        </main>
      )}

      {tab === 'layout' && chosen && (
        <main className="grid-layout">
          <section className="card">
            <h2>Edit layout</h2>
            <LayoutCanvas layout={layout} onChange={setLayout} />
          </section>
          <section className="card">
            <h2>Chosen image</h2>
            <SvgView image={chosen} />
            <div className="sub">Updated layout preview</div>
            <SvgView image={layoutImage} className="thumb" />
            {layoutAtChoice && layoutAtChoice !== layout && (
              <>
                <div className="sub">Layout when the image was chosen</div>
                <SvgView image={renderLayout(layoutAtChoice)} className="thumb faded" />
                <button onClick={() => setLayout(layoutAtChoice)}>Revert to that layout</button>
              </>
            )}
            <div className="muted small">To render the new layout, go back to “Compose &amp; generate”.</div>
          </section>
        </main>
      )}
    </div>
  );
}

function Param({ label, value, bar }: { label: string; value: string | number; bar?: number }) {
  return (
    <div className="param">
      <span className="muted small">{label}</span>
      <b>{value}</b>
      {bar !== undefined && (
        <span className="bar">
          <span style={{ width: `${Math.round(bar * 100)}%` }} />
        </span>
      )}
    </div>
  );
}

function ResultList({ title, items, busy }: { title: string; items: SvgImage[]; busy: boolean }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {busy && <div className="loading">The model is editing… (can take a minute)</div>}
      {!items.length && !busy && <div className="muted">Results appear here. Each edit starts from the chosen image.</div>}
      {items.map((r) => (
        <figure key={r.id}>
          <SvgView image={r} />
          <figcaption>{r.note}</figcaption>
        </figure>
      ))}
    </section>
  );
}
