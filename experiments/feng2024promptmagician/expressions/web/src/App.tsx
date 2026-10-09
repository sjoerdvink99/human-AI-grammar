import { useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS, SAMPLERS,
  type Exploration, type GenerationSettings, type ImageItem, type SampledParameters,
} from '../../shared/types';
import { evaluate, explore, svgUrl } from './lib/api';
import { matchKeyword } from './lib/details';
import { ImageBrowser, type Region } from './components/ImageBrowser';
import { KeywordPanel } from './components/KeywordPanel';
import { ResultDetails } from './components/ResultDetails';
import { EvaluationPanel } from './components/EvaluationPanel';
import { ImageDetail } from './components/ImageDetail';

/** One round of the process-1 loop; earlier rounds are kept so users can go back and compare. */
interface Round { exploration: Exploration }

interface Running {
  stage: string;
  detail?: string;
  params: SampledParameters[];
  images: (ImageItem | 'error' | null)[];
}

export default function App() {
  // prompt_1 + generation_settings_1 (instruction)
  const [prompt, setPrompt] = useState('');
  const [settings, setSettings] = useState<GenerationSettings>(DEFAULT_SETTINGS);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [current, setCurrent] = useState(-1);
  const [running, setRunning] = useState<Running | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // selections
  const [selectedIds, setSelectedIds] = useState<string[]>([]); // selected_images_1
  const [chosen, setChosen] = useState<string[]>([]); // chosen_keywords_1
  const [mode, setMode] = useState<'select' | 'zoom'>('select');
  const [zoom, setZoom] = useState<Region | null>(null); // exploration_region_1 → browser_3
  const [inspectedKeyword, setInspectedKeyword] = useState<string | null>(null); // inspected_keyword_1
  const [inspectedImage, setInspectedImage] = useState<string | null>(null); // inspected_image_1
  const [contextKeywords, setContextKeywords] = useState<string[]>([]); // context_keywords_1
  const [finalImage, setFinalImage] = useState<ImageItem | null>(null); // final_image_1

  // process 2 state
  const [evalKeywords, setEvalKeywords] = useState<string[]>([]); // evaluation_keywords_1
  const [evalTexts, setEvalTexts] = useState<string[]>([]);
  const [ratings, setRatings] = useState<Record<string, number> | null>(null); // image_ratings_1
  const [ratingRange, setRatingRange] = useState<[number, number] | null>(null); // rating_range_1
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const ex = rounds[current]?.exploration ?? null;
  const items = useMemo(() => (ex ? [...ex.generated, ...ex.retrieved] : []), [ex]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  // filtered_images_1 (tool select on rating_range)
  const filteredIds = useMemo(() => {
    if (!ratings || !ratingRange) return null;
    return new Set(Object.entries(ratings).filter(([, r]) => r >= ratingRange[0] && r <= ratingRange[1]).map(([id]) => id));
  }, [ratings, ratingRange]);
  // matching_images_1 (tool match on inspected_keyword)
  const highlightIds = useMemo(
    () => (inspectedKeyword ? new Set(matchKeyword(items, inspectedKeyword)) : null),
    [items, inspectedKeyword],
  );
  const normRatings = useMemo(() => {
    if (!ratings) return null;
    const v = Object.values(ratings);
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    return Object.fromEntries(Object.entries(ratings).map(([k, r]) => [k, (r - lo) / (hi - lo || 1)]));
  }, [ratings]);

  const resetSelections = () => {
    setSelectedIds([]); setZoom(null); setInspectedKeyword(null); setContextKeywords([]);
    setRatings(null); setRatingRange(null); setEvalTexts([]);
  };

  // Process 1 trigger: Generate (first round, and every later round of the loop).
  async function generate() {
    if (!prompt.trim() || running) return;
    setError(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning({ stage: 'Starting', params: [], images: [] });
    try {
      await explore(prompt.trim(), settings, (e) => {
        if (e.type === 'stage') setRunning((r) => r && { ...r, stage: e.stage, detail: e.detail });
        else if (e.type === 'params') setRunning((r) => r && { ...r, params: e.sampledParameters, images: e.sampledParameters.map(() => null) });
        else if (e.type === 'image') setRunning((r) => r && { ...r, images: r.images.map((x, i) => (i === e.index ? e.image : x)) });
        else if (e.type === 'image_error') setRunning((r) => r && { ...r, images: r.images.map((x, i) => (i === e.index ? 'error' : x)) });
        else if (e.type === 'error') setError(e.error);
        else if (e.type === 'done') {
          setRounds((rs) => {
            setCurrent(rs.length);
            return [...rs, { exploration: e.exploration }];
          });
          resetSelections();
          setChosen([]);
        }
      }, ctrl.signal);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setRunning(null);
    }
  }

  // Human modify (closes the process-1 loop): chosen keywords go into the prompt.
  function addChosenToPrompt() {
    const extra = chosen.filter((k) => !prompt.toLowerCase().includes(k));
    if (extra.length) setPrompt((p) => [p.trim().replace(/,\s*$/, ''), ...extra].filter(Boolean).join(', '));
    setChosen([]);
  }

  async function runEvaluation() {
    if (!ex) return;
    setEvalLoading(true); setEvalError(null);
    try {
      const r = await evaluate(ex.roundId, evalKeywords);
      setRatings(r.ratings); setEvalTexts(r.evaluationTexts); setRatingRange(null);
    } catch (e) {
      setEvalError((e as Error).message);
    } finally {
      setEvalLoading(false);
    }
  }

  const selected = selectedIds.map((id) => byId.get(id)).filter((x): x is ImageItem => !!x);
  const inspected = inspectedImage ? byId.get(inspectedImage) : undefined;
  const set = <K extends keyof GenerationSettings>(k: K, v: GenerationSettings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  const browserVersion = inspectedKeyword ? 'keyword highlight' : zoom ? 'zoomed' : filteredIds ? 'filtered' : 'overview';

  return (
    <div className="app">
      <header>
        <h1>System X <span>prompt exploration for text-to-image</span></h1>
        {rounds.length > 0 && (
          <nav className="rounds">
            {rounds.map((r, i) => (
              <button key={r.exploration.roundId} className={i === current ? 'active' : ''}
                title={r.exploration.prompt}
                onClick={() => { setCurrent(i); resetSelections(); }}>
                <img src={svgUrl(r.exploration.generated[0]?.svg ?? '')} />
                Round {i + 1}
              </button>
            ))}
          </nav>
        )}
        {finalImage && (
          <div className="final">
            <img src={svgUrl(finalImage.svg)} />
            <div>
              <strong>Final image</strong>
              <a download="final-image.svg" href={svgUrl(finalImage.svg)}>Download SVG</a>
              <button onClick={() => setFinalImage(null)}>Clear</button>
            </div>
          </div>
        )}
      </header>

      <main>
        <aside className="left">
          <section className="panel">
            <h3>Prompt</h3>
            <textarea value={prompt} rows={5} placeholder="e.g. a lighthouse on a cliff at night"
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && generate()} />
            {chosen.length > 0 && (
              <div className="chosen">
                <div className="subhead">Chosen keywords</div>
                <div className="chips">
                  {chosen.map((k) => (
                    <span key={k} className="chip on">{k}
                      <button className="x" onClick={() => setChosen(chosen.filter((c) => c !== k))}>×</button>
                    </span>
                  ))}
                </div>
                <button onClick={addChosenToPrompt}>Add to prompt</button>
              </div>
            )}
            <details className="settings" open>
              <summary>Generation settings</summary>
              <label>Images <input type="number" min={1} max={16} value={settings.numImages} onChange={(e) => set('numImages', +e.target.value)} /></label>
              <label>Guidance scale
                <span className="pair">
                  <input type="number" step={0.5} min={1} max={30} value={settings.cfgMin} onChange={(e) => set('cfgMin', +e.target.value)} />
                  –
                  <input type="number" step={0.5} min={1} max={30} value={settings.cfgMax} onChange={(e) => set('cfgMax', +e.target.value)} />
                </span>
              </label>
              <label>Steps <input type="number" min={5} max={150} value={settings.steps} onChange={(e) => set('steps', +e.target.value)} /></label>
              <label>Sampler
                <select value={settings.sampler} onChange={(e) => set('sampler', e.target.value)}>
                  <option value="auto">auto (from DiffusionDB)</option>
                  {SAMPLERS.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>
              <label>Retrieved images <input type="number" min={5} max={200} value={settings.numRetrieved} onChange={(e) => set('numRetrieved', +e.target.value)} /></label>
              <label>Clusters <input type="number" min={1} max={12} value={settings.numClusters} onChange={(e) => set('numClusters', +e.target.value)} /></label>
            </details>
            <div className="row">
              <button className="primary" disabled={!prompt.trim() || !!running} onClick={generate}>
                {running ? 'Generating…' : rounds.length ? 'Generate again' : 'Generate'}
              </button>
              {running && <button onClick={() => abortRef.current?.abort()}>Cancel</button>}
            </div>
            {error && <div className="error">{error}</div>}
          </section>

          <EvaluationPanel
            disabled={!ex}
            keywords={evalKeywords}
            onKeywordsChange={setEvalKeywords}
            onEvaluate={runEvaluation}
            loading={evalLoading}
            error={evalError}
            evaluationTexts={evalTexts}
            ratings={ratings}
            range={ratingRange}
            onRangeChange={setRatingRange}
            filteredCount={filteredIds?.size ?? 0}
          />
        </aside>

        <section className="center">
          <div className="toolbar">
            <div className="seg">
              <button className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')}>Select</button>
              <button className={mode === 'zoom' ? 'on' : ''} onClick={() => setMode('zoom')}>Zoom</button>
            </div>
            {zoom && <button onClick={() => setZoom(null)}>Reset zoom</button>}
            {selectedIds.length > 0 && <button onClick={() => setSelectedIds([])}>Clear selection ({selectedIds.length})</button>}
            <span className="legend"><i className="sw gen" /> generated <i className="sw ret" /> DiffusionDB · view: {browserVersion}</span>
            {ex && <span className="legend muted">“{ex.prompt}”</span>}
          </div>
          <div className="map-wrap">
            {ex ? (
              <ImageBrowser
                items={items}
                layout={ex.layout}
                clusters={ex.clusters}
                selectedIds={new Set(selectedIds)}
                filteredIds={filteredIds}
                highlightIds={highlightIds}
                ratings={normRatings}
                zoom={zoom}
                mode={mode}
                onSelect={(ids, additive) => {
                  // In the filtered view (browser_2), selection is restricted to the filtered images (process 3).
                  const allowed = filteredIds ? ids.filter((id) => filteredIds.has(id)) : ids;
                  setSelectedIds(additive ? [...new Set([...selectedIds, ...allowed])] : allowed);
                  setContextKeywords([]);
                }}
                onZoom={setZoom}
                onInspect={setInspectedImage}
                onKeywordClick={(k) => setInspectedKeyword(inspectedKeyword === k ? null : k)}
              />
            ) : (
              <div className="empty">
                {running ? 'Generating… the map appears when images are encoded.' : 'Write a prompt and press Generate.'}
              </div>
            )}
            {running && (
              <div className="progress">
                <div className="stage">{running.stage}{running.detail ? ` · ${running.detail}` : ''}</div>
              </div>
            )}
          </div>
          <div className="gallery">
            <div className="subhead">Generated images {ex && !running ? `· round ${current + 1}` : ''}</div>
            <div className="strip">
              {running
                ? running.images.map((im, i) => (
                    <div key={i} className="thumb loading">
                      {im && im !== 'error' ? <img src={svgUrl(im.svg)} /> : im === 'error' ? <span>failed</span> : <span className="spinner" />}
                      <small>cfg {running.params[i]?.cfg}</small>
                    </div>
                  ))
                : ex?.generated.map((g) => (
                    <div key={g.id} className={`thumb ${finalImage?.id === g.id ? 'final-pick' : ''} ${selectedIds.includes(g.id) ? 'sel' : ''}`}>
                      <img src={svgUrl(g.svg)} onClick={() => setInspectedImage(g.id)} />
                      <small>cfg {g.cfg}</small>
                      <button onClick={() => setFinalImage(g)}>{finalImage?.id === g.id ? '✓ final' : 'Choose'}</button>
                    </div>
                  ))}
            </div>
          </div>
        </section>

        <aside className="right">
          <KeywordPanel
            keywords={ex?.keywords ?? []}
            inspected={inspectedKeyword}
            chosen={chosen}
            onInspect={setInspectedKeyword}
            onChoose={(k) => setChosen((c) => [...new Set([...c, k])])}
            matchCount={highlightIds?.size ?? 0}
          />
          <ResultDetails
            selected={selected}
            contextKeywords={contextKeywords}
            chosen={chosen}
            onToggleContext={(k) => setContextKeywords((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))}
            onChoose={(k) => setChosen((c) => [...new Set([...c, k])])}
            onInspect={setInspectedImage}
            onUseCfgRange={(lo, hi) => setSettings((s) => ({ ...s, cfgMin: lo, cfgMax: Math.max(hi, lo) }))}
          />
        </aside>
      </main>

      {inspected && (
        <ImageDetail
          img={inspected}
          rating={ratings?.[inspected.id]}
          onClose={() => setInspectedImage(null)}
          onChooseFinal={(img) => { setFinalImage(img); setInspectedImage(null); }}
        />
      )}
    </div>
  );
}
