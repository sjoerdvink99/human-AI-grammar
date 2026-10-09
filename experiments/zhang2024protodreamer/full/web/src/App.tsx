import { useEffect, useMemo, useRef, useState } from 'react';
import * as api from './api';
import { CameraCapture } from './components/CameraCapture';
import { BrushCanvas } from './components/BrushCanvas';
import { DragCanvas, type Anchor, type Displacement } from './components/DragCanvas';
import { MATERIALS } from './design/materials';
import { PART_COLORS } from './design/colors';
import { STYLE_NAMES, STYLE_PRESETS, type Style } from './design/styles';
import { getPixels, hexToRgb, maskToPng, svgToDataUrl, type Photo } from './tools/image';
import { DEFAULT_CONTROL_WEIGHTS, composeStyledPrompt, extract, extractPromptText } from './tools/prepare';
import { dilate, type Mask } from './tools/segment';
import { startVoice, voiceSupported, type VoiceSession } from './tools/voice';
import type { Busy, Round, SchemeVersion } from './types';

const EXAMPLE =
  'A cordless handheld vacuum for cleaning car interiors. The red part is an ergonomic grip with soft rubber texture. The blue part is a transparent dust container. The yellow part is a slim nozzle with an LED light.';

let nextId = 1;
const newId = () => `v${nextId++}`;

function newRound(version: number, from?: Round): Round {
  return {
    version,
    physical_model: { note: '', built: !!from },
    requirements: from?.requirements ?? '',
    style: from?.style ?? 'none',
  };
}

function Elapsed({ busy }: { busy: Busy }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  if (!busy) return null;
  return (
    <span className="busy">
      <span className="spinner" /> {busy.label} · {Math.round((Date.now() - busy.started) / 1000)}s
    </span>
  );
}

export default function App() {
  const [rounds, setRounds] = useState<Round[]>([newRound(1)]);
  const [roundIdx, setRoundIdx] = useState(0);
  const round = rounds[roundIdx];
  const [schemes, setSchemes] = useState<SchemeVersion[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const scheme = schemes.find((s) => s.id === currentId) ?? null;
  const [tab, setTab] = useState<'generate' | 'refine'>('generate');
  const [mode, setMode] = useState<'region' | 'adjust' | 'iterate'>('region');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  const updateRound = (patch: Partial<Round>, idx = roundIdx) =>
    setRounds((rs) => rs.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setError(null);
    setBusy({ label, started: Date.now() });
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---------------- Process 1: Generate design schemes ----------------
  // [tool_3 extract] -> [tool_3 compose] -> [model_1 generate]~ -> [model_2 modify]~ (one call per control weight)
  async function generateSchemes(idx = roundIdx, skipModel1 = false) {
    const r = rounds[idx];
    if (!r.captured_image) return;
    const photo = r.captured_image;
    setPicked(null);
    await run('Preparing prompts and color masks (tool_3)', async () => {
      let prep: Partial<Round> = r;
      if (!skipModel1) {
        const ex = extract(r.requirements, await getPixels(photo), photo.width, photo.height);
        prep = {
          global_prompt: ex.global_prompt,
          local_prompts: ex.local_prompts,
          warnings: ex.warnings,
          color_masks: ex.color_masks.map((m) => ({
            ...m,
            png: maskToPng(m),
            overlay: maskToPng(m, hexToRgb(PART_COLORS[m.color].swatch), 140),
          })),
          styled_prompt: composeStyledPrompt(ex.global_prompt, r.style),
          control_weights: DEFAULT_CONTROL_WEIGHTS,
          initial_scheme: undefined,
          candidate_schemes: undefined,
        };
        updateRound(prep, idx);
        setBusy({ label: 'model_1 generating the initial scheme', started: Date.now() });
        const out = await api.model1Generate({
          captured_image: photo.dataUrl,
          styled_prompt: prep.styled_prompt!,
          width: photo.width,
          height: photo.height,
        });
        prep = { ...prep, initial_scheme: out.initial_scheme };
        updateRound({ initial_scheme: out.initial_scheme }, idx);
      }
      const masks = prep.color_masks ?? [];
      if (!masks.length) {
        updateRound({ candidate_schemes: [prep.initial_scheme!] }, idx);
        return;
      }
      const weights = prep.control_weights ?? DEFAULT_CONTROL_WEIGHTS;
      setBusy({ label: `model_2 inpainting ${masks.length} part(s) at ${weights.length} control weights`, started: Date.now() });
      updateRound({ candidate_schemes: undefined }, idx);
      const results = await Promise.all(
        weights.map((w) =>
          api
            .model2Modify({
              base: prep.initial_scheme!,
              width: photo.width,
              height: photo.height,
              control_weight: w,
              regions: masks.map((m) => ({
                id: m.color,
                prompt: prep.local_prompts!.find((lp) => lp.color === m.color)!.prompt,
                mask_png: m.png,
                bbox: m.bbox,
              })),
            })
            .then((o) => o.scheme)
            .catch((e) => {
              console.error(e);
              return null;
            }),
        ),
      );
      if (results.every((x) => x === null)) throw new Error('model_2 failed for every control weight');
      updateRound({ candidate_schemes: results }, idx);
    });
  }

  // [human select] candidate -> scheme_1
  function chooseCandidate(i: number) {
    const svg = round.candidate_schemes?.[i];
    if (!svg || !round.captured_image) return;
    const v: SchemeVersion = {
      id: newId(),
      kind: 'scheme',
      svg,
      width: round.captured_image.width,
      height: round.captured_image.height,
      round: round.version,
      note: `Round ${round.version}, candidate ${i + 1} (control weight ${round.control_weights?.[i]})`,
    };
    setSchemes((s) => [...s, v]);
    setCurrentId(v.id);
    setTab('refine');
  }

  // ---------------- Process 2 / 3 results awaiting review ----------------
  const [result, setResult] = useState<SchemeVersion | null>(null);
  const adopt = () => {
    if (!result) return;
    setSchemes((s) => [...s, result]);
    setCurrentId(result.id);
    setResult(null);
  };

  // Process 2 state
  const [maskedRegion, setMaskedRegion] = useState<Mask | null>(null);
  const [localEdit, setLocalEdit] = useState('');
  const [brush, setBrush] = useState(36);
  const [clearKey, setClearKey] = useState(0);

  async function regenerateRegion() {
    if (!scheme || !maskedRegion || !localEdit.trim()) return;
    const m = dilate(maskedRegion, 2);
    await run('model_2 regenerating the masked region', async () => {
      const out = await api.model2Modify({
        base: scheme.svg,
        width: scheme.width,
        height: scheme.height,
        control_weight: 0.8,
        regions: [{ id: 'brush', prompt: localEdit.trim(), mask_png: maskToPng(m), bbox: m.bbox }],
      });
      setResult({
        id: newId(),
        kind: 'regenerated_scheme',
        svg: out.scheme,
        width: scheme.width,
        height: scheme.height,
        round: scheme.round,
        parentId: scheme.id,
        note: `Region: “${localEdit.trim()}”`,
      });
    });
  }

  // Process 3 state
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const [displacements, setDisplacements] = useState<Displacement[]>([]);
  async function adjustDetails() {
    if (!scheme) return;
    const moves = anchors.map((a, i) => ({ a, d: displacements[i] })).filter(({ d }) => Math.hypot(d.dx, d.dy) > 2);
    if (!moves.length) return;
    await run('model_3 applying point-based adjustments', async () => {
      const out = await api.model3Modify({
        scheme: scheme.svg,
        width: scheme.width,
        height: scheme.height,
        anchors: moves.map((m) => m.a),
        displacements: moves.map((m) => m.d),
      });
      setResult({
        id: newId(),
        kind: 'adjusted_scheme',
        svg: out.adjusted_scheme,
        width: scheme.width,
        height: scheme.height,
        round: scheme.round,
        parentId: scheme.id,
        note: `Adjusted ${moves.length} point(s): ${out.description}`,
      });
    });
  }

  useEffect(() => {
    setResult(null);
    setAnchors([]);
    setDisplacements([]);
    setClearKey((k) => k + 1);
  }, [currentId, mode]);

  // ---------------- Process 4: Iterate the physical prototype ----------------
  const [iterNote, setIterNote] = useState('');
  function iterateCaptured(photo: Photo) {
    const prev = rounds[rounds.length - 1];
    const r: Round = {
      ...newRound(prev.version + 1, round),
      physical_model: { note: iterNote, built: true },
      captured_image: photo,
    };
    setRounds((rs) => [...rs, r]);
    setRoundIdx(rounds.length);
    setIterNote('');
    setTab('generate');
  }

  // ---------------- Voice (tool_2) ----------------
  const voice = useRef<VoiceSession | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const toggleVoice = () => {
    if (listening) return voice.current?.stop();
    setListening(true);
    voice.current = startVoice(
      (final, inter) => {
        setInterim(inter);
        if (final.trim())
          setRounds((rs) =>
            rs.map((r, i) =>
              i === roundIdx ? { ...r, requirements: `${r.requirements}${r.requirements && !/\s$/.test(r.requirements) ? ' ' : ''}${final.trim()}.` } : r,
            ),
          );
      },
      (err) => {
        setListening(false);
        setInterim('');
        if (err && err !== 'no-speech' && err !== 'aborted') setError(`Voice input: ${err}`);
      },
    );
  };

  const detected = useMemo(() => extractPromptText(round.requirements).local_prompts, [round.requirements]);
  const [showMasks, setShowMasks] = useState(true);
  const canGenerate = !!round.captured_image && round.requirements.trim().length > 0 && !busy;

  return (
    <div className="app">
      <header>
        <h1>System X <small>physical prototypes → concept schemes</small></h1>
        <nav>
          <button className={tab === 'generate' ? 'active' : ''} onClick={() => setTab('generate')}>
            Generate schemes
          </button>
          <button className={tab === 'refine' ? 'active' : ''} disabled={!scheme} onClick={() => setTab('refine')}>
            Refine scheme
          </button>
        </nav>
        <Elapsed busy={busy} />
      </header>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <small>(click to dismiss)</small>
        </div>
      )}

      {tab === 'generate' && (
        <main className="two">
          <aside>
            {rounds.length > 1 && (
              <div className="rounds">
                {rounds.map((r, i) => (
                  <button key={i} className={i === roundIdx ? 'active' : ''} onClick={() => setRoundIdx(i)}>
                    Round {r.version}
                  </button>
                ))}
              </div>
            )}
            <section>
              <h3><span className="n">1</span> Build the prototype</h3>
              <p className="hint">Use colored materials and give each part its own color, so the parts can be told apart:</p>
              <ul className="materials">
                {MATERIALS.map((m) => (
                  <li key={m.name}><b>{m.name}</b>: {m.use}</li>
                ))}
              </ul>
              <div className="swatches">
                {Object.entries(PART_COLORS).map(([c, v]) => (
                  <span key={c} className="swatch" style={{ background: v.swatch }} title={c} />
                ))}
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={round.physical_model.built}
                  onChange={(e) => updateRound({ physical_model: { ...round.physical_model, built: e.target.checked } })}
                />
                Prototype {round.version > 1 ? `v${round.version} ` : ''}is built
              </label>
            </section>
            <section className={round.physical_model.built ? '' : 'dim'}>
              <h3><span className="n">2</span> Photograph it</h3>
              <CameraCapture label="Open camera" onCapture={(p) => updateRound({ captured_image: p })} />
              {round.captured_image && <img className="thumb" src={round.captured_image.dataUrl} alt="captured prototype" />}
            </section>
            <section className={round.captured_image ? '' : 'dim'}>
              <h3><span className="n">3</span> Describe requirements</h3>
              <p className="hint">Speak or type. Name each part by its color (“the red part is…”).</p>
              <textarea
                rows={6}
                value={round.requirements}
                placeholder={EXAMPLE}
                onChange={(e) => updateRound({ requirements: e.target.value })}
              />
              {interim && <p className="interim">🎙 {interim}</p>}
              <div className="row">
                {voiceSupported() ? (
                  <button className={listening ? 'rec' : ''} onClick={toggleVoice}>
                    {listening ? '■ Stop' : '🎙 Speak'}
                  </button>
                ) : (
                  <span className="hint">Voice input needs Chrome or Edge.</span>
                )}
                {!round.requirements && (
                  <button className="link" onClick={() => updateRound({ requirements: EXAMPLE })}>Use example</button>
                )}
              </div>
              {detected.length > 0 && (
                <div className="chips">
                  {detected.map((lp) => (
                    <span key={lp.color} className="chip" style={{ borderColor: PART_COLORS[lp.color].swatch }}>
                      <i style={{ background: PART_COLORS[lp.color].swatch }} />
                      {lp.color}
                    </span>
                  ))}
                </div>
              )}
            </section>
            <section className={round.requirements ? '' : 'dim'}>
              <h3><span className="n">4</span> Pick a style (optional)</h3>
              <div className="styles">
                {STYLE_NAMES.map((s) => (
                  <button key={s} className={round.style === s ? 'active' : ''} onClick={() => updateRound({ style: s as Style })}>
                    {STYLE_PRESETS[s].label}
                  </button>
                ))}
              </div>
            </section>
            <button className="primary big" disabled={!canGenerate} onClick={() => generateSchemes()}>
              ✨ Generate design schemes
            </button>
          </aside>

          <section className="pipeline">
            {!round.captured_image && (
              <div className="empty">
                <p>Build a physical prototype with colored parts, photograph it, and describe what each colored part should become.</p>
              </div>
            )}
            {round.captured_image && (
              <div className="cards">
                <figure className="card">
                  <figcaption>
                    captured_image_{round.version}
                    {round.color_masks?.length ? (
                      <label className="check small">
                        <input type="checkbox" checked={showMasks} onChange={(e) => setShowMasks(e.target.checked)} /> color masks
                      </label>
                    ) : null}
                  </figcaption>
                  <div className="stage">
                    <img src={round.captured_image.dataUrl} alt="prototype" />
                    {showMasks && round.color_masks?.map((m) => <img key={m.color} className="overlay" src={m.overlay} alt="" />)}
                  </div>
                </figure>
                {round.styled_prompt && (
                  <div className="card prompts">
                    <h4>Prepared prompts (tool_3)</h4>
                    <p><b>styled prompt</b> {round.styled_prompt}</p>
                    {round.local_prompts?.map((lp) => (
                      <p key={lp.color}>
                        <i className="dot" style={{ background: PART_COLORS[lp.color].swatch }} /> <b>{lp.color}</b> {lp.prompt}
                      </p>
                    ))}
                    <p>
                      <b>control weights</b>{' '}
                      {round.control_weights?.map((w) => (
                        <span key={w} className="weight"><span style={{ width: `${w * 100}%` }} />{w}</span>
                      ))}
                    </p>
                    {round.warnings?.map((w) => <p key={w} className="warn">{w}</p>)}
                  </div>
                )}
                {round.initial_scheme && (
                  <figure className="card">
                    <figcaption>initial_scheme (model_1)</figcaption>
                    <img src={svgToDataUrl(round.initial_scheme)} alt="initial scheme" />
                  </figure>
                )}
              </div>
            )}
            {round.candidate_schemes && (
              <>
                <h3>
                  Candidate schemes <small>pick one to refine</small>
                  <span className="spacer" />
                  {(round.color_masks?.length ?? 0) > 0 && (
                    <button disabled={!!busy} onClick={() => generateSchemes(roundIdx, true)}>↻ New candidates</button>
                  )}
                  <button disabled={!!busy} onClick={() => generateSchemes()}>↻ Generate again</button>
                </h3>
                <div className="gallery">
                  {round.candidate_schemes.map((c, i) => (
                    <figure
                      key={i}
                      className={`card candidate ${picked === i ? 'picked' : ''} ${c ? '' : 'failed'}`}
                      onClick={() => c && setPicked(i)}
                    >
                      {c ? <img src={svgToDataUrl(c)} alt={`candidate ${i + 1}`} /> : <div className="failed-box">generation failed</div>}
                      <figcaption>
                        {round.control_weights && round.candidate_schemes!.length > 1 ? `control weight ${round.control_weights[i]}` : 'scheme'}
                        {picked === i && (
                          <button className="primary" onClick={() => chooseCandidate(i)}>Use this scheme →</button>
                        )}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </>
            )}
          </section>
        </main>
      )}

      {tab === 'refine' && scheme && (
        <main className="two">
          <aside>
            <div className="modes">
              <button className={mode === 'region' ? 'active' : ''} onClick={() => setMode('region')}>Regenerate region</button>
              <button className={mode === 'adjust' ? 'active' : ''} onClick={() => setMode('adjust')}>Adjust details</button>
              <button className={mode === 'iterate' ? 'active' : ''} onClick={() => setMode('iterate')}>Iterate prototype</button>
            </div>
            {mode === 'region' && (
              <section>
                <h3><span className="n">1</span> Brush over the area to change</h3>
                <label className="slider">
                  Brush size <input type="range" min={8} max={120} value={brush} onChange={(e) => setBrush(+e.target.value)} /> {brush}px
                </label>
                <button onClick={() => setClearKey((k) => k + 1)}>Clear mask</button>
                <h3><span className="n">2</span> Describe the change</h3>
                <textarea rows={3} value={localEdit} placeholder="e.g. add a row of ventilation slots" onChange={(e) => setLocalEdit(e.target.value)} />
                <button className="primary big" disabled={!maskedRegion || !localEdit.trim() || !!busy} onClick={regenerateRegion}>
                  Regenerate region
                </button>
              </section>
            )}
            {mode === 'adjust' && (
              <section>
                <h3><span className="n">1</span> Place anchors and drag arrows</h3>
                <p className="hint">Click on a part to place an anchor, then drag to where that point should move. Drag an arrow head to change it.</p>
                <ol className="anchors">
                  {anchors.map((a, i) => (
                    <li key={i}>
                      ({Math.round(a.x)}, {Math.round(a.y)}) → ({Math.round(a.x + displacements[i].dx)}, {Math.round(a.y + displacements[i].dy)})
                      <button
                        className="link"
                        onClick={() => {
                          setAnchors(anchors.filter((_, j) => j !== i));
                          setDisplacements(displacements.filter((_, j) => j !== i));
                        }}
                      >
                        remove
                      </button>
                    </li>
                  ))}
                </ol>
                {anchors.length > 0 && <button onClick={() => { setAnchors([]); setDisplacements([]); }}>Clear all</button>}
                <button
                  className="primary big"
                  disabled={!displacements.some((d) => Math.hypot(d.dx, d.dy) > 2) || !!busy}
                  onClick={adjustDetails}
                >
                  Apply adjustments
                </button>
              </section>
            )}
            {mode === 'iterate' && (
              <section>
                <h3>Iterate the physical prototype</h3>
                <p className="hint">
                  Compare the scheme with your prototype, then change or extend the physical model with your materials. Photograph the revised
                  prototype to start round {rounds[rounds.length - 1].version + 1}; your requirements and style carry over.
                </p>
                <textarea rows={2} value={iterNote} placeholder="What did you change? (optional note)" onChange={(e) => setIterNote(e.target.value)} />
                <CameraCapture label="Photograph revised prototype" onCapture={iterateCaptured} />
              </section>
            )}
          </aside>

          <section className="workbench">
            <div className="compare">
              <figure className="card main">
                <figcaption>
                  scheme <small>{scheme.note}</small>
                  <a className="link" download={`scheme-${scheme.id}.svg`} href={svgToDataUrl(scheme.svg)}>download SVG</a>
                </figcaption>
                {mode === 'region' && (
                  <BrushCanvas
                    src={svgToDataUrl(scheme.svg)}
                    width={scheme.width}
                    height={scheme.height}
                    brush={brush}
                    clearKey={clearKey}
                    onChange={setMaskedRegion}
                  />
                )}
                {mode === 'adjust' && (
                  <DragCanvas
                    src={svgToDataUrl(scheme.svg)}
                    width={scheme.width}
                    height={scheme.height}
                    anchors={anchors}
                    displacements={displacements}
                    onChange={(a, d) => { setAnchors(a); setDisplacements(d); }}
                  />
                )}
                {mode === 'iterate' && <img src={svgToDataUrl(scheme.svg)} alt="scheme" />}
              </figure>
              {mode === 'iterate' && rounds.find((r) => r.version === scheme.round)?.captured_image && (
                <figure className="card">
                  <figcaption>your prototype (round {scheme.round})</figcaption>
                  <img src={rounds.find((r) => r.version === scheme.round)!.captured_image!.dataUrl} alt="prototype" />
                </figure>
              )}
              {mode !== 'iterate' && result && (
                <figure className="card result">
                  <figcaption>
                    {result.kind} <small>{result.note}</small>
                  </figcaption>
                  <img src={svgToDataUrl(result.svg)} alt="result" />
                  <div className="row">
                    <button className="primary" onClick={adopt}>Keep as current scheme</button>
                    <button disabled={!!busy} onClick={mode === 'region' ? regenerateRegion : adjustDetails}>↻ Try again</button>
                    <button onClick={() => setResult(null)}>Discard</button>
                  </div>
                </figure>
              )}
            </div>
            <div className="history">
              <h4>Versions</h4>
              <div className="strip">
                {schemes.map((s) => (
                  <figure key={s.id} className={`thumbcard ${s.id === currentId ? 'active' : ''}`} onClick={() => setCurrentId(s.id)} title={s.note}>
                    <img src={svgToDataUrl(s.svg)} alt={s.note} />
                    <figcaption>{s.kind.replace('_', ' ')}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
