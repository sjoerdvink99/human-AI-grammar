import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type StoredAnalysis } from './api';
import { Viewer, type Level, type ViewState } from './viewer/Viewer';
import { CellPanel, CriteriaTable, PipelineProgress, RecommendationList, SettingsPanel } from './components/Panels';
import { recommend, thresholdFor } from '../shared/recommend';
import {
  DEFAULT_SETTINGS,
  type EvidenceCard,
  type MitosisDetection,
  type MitosisJudgment,
  type PipelineStatus,
  type Region,
  type RecommendationSettings,
  type Scan,
  type Tile,
} from '../shared/types';

type Rect = { x: number; y: number; w: number; h: number };

export default function App() {
  const [scans, setScans] = useState<Scan[]>([]);
  const [scan, setScan] = useState<Scan | null>(null);
  const [analysis, setAnalysis] = useState<StoredAnalysis | null>(null);
  const [status, setStatus] = useState<PipelineStatus | null>(null);
  const [busy, setBusy] = useState(false);

  // recommendation_settings (process 5); settingsVersion counts recomputations (…_1, …_2, …)
  const [settings, setSettings] = useState<RecommendationSettings>(DEFAULT_SETTINGS);
  const [settingsVersion, setSettingsVersion] = useState(1);
  const [aiEnabled, setAiEnabled] = useState(true);

  // Navigation state: selected_local, selected_hpf / selected_next_hpf, selected_cell
  const [level, setLevel] = useState<Level>('overview');
  const [selectedLocalId, setSelectedLocalId] = useState<string>();
  const [hpfTileId, setHpfTileId] = useState<string>();
  const [selectedCellId, setSelectedCellId] = useState<string>();
  const [view, setView] = useState<ViewState>({ cx: 0, cy: 0, scale: 0.2, animate: false });
  const size = useRef({ w: 800, h: 600 });

  // mitosis_judgment (process 3), evidence_card (process 4)
  const [judgments, setJudgments] = useState<Record<string, MitosisJudgment>>({});
  const [evidence, setEvidence] = useState<Record<string, EvidenceCard>>({});
  const [evidenceState, setEvidenceState] = useState<'idle' | 'loading' | 'error'>('idle');

  useEffect(() => {
    api.listScans().then(setScans);
  }, []);

  const fit = useCallback((r: Rect, pad = 0.92, animate = true) => {
    const { w, h } = size.current;
    setView({ cx: r.x + r.w / 2, cy: r.y + r.h / 2, scale: Math.min(w / r.w, h / r.h) * pad, animate });
  }, []);

  const openScan = useCallback(
    async (id: string) => {
      const res = await api.getScan(id);
      setScan(res.scan);
      setAnalysis(res.analysis);
      setStatus(res.status);
      setSettings(DEFAULT_SETTINGS);
      setSettingsVersion(1);
      setLevel('overview');
      setSelectedLocalId(undefined);
      setHpfTileId(undefined);
      setSelectedCellId(undefined);
      setEvidence({});
      setJudgments(await api.judgments(id));
      requestAnimationFrame(() => fit({ x: 0, y: 0, w: res.scan.width, h: res.scan.height }, 0.96, false));
      // Process 1 trigger: when a scan is loaded and has no analysis yet, compute recommendations.
      if (!res.analysis) setStatus(await api.analyze(id));
    },
    [fit],
  );

  // Poll pipeline progress while process 1 runs.
  useEffect(() => {
    if (!scan || !status || status.state !== 'running') return;
    const t = setInterval(async () => {
      const s = await api.status(scan.id);
      setStatus(s);
      if (s.state === 'done') {
        const res = await api.getScan(scan.id);
        setAnalysis(res.analysis);
      }
    }, 1500);
    return () => clearInterval(t);
  }, [scan, status]);

  // Process 5: [tool select] + [tool rank] (+ explanations) recomputed from criteria_1 and mitosis_scores_1 with the settings.
  const rec = useMemo(() => {
    if (!analysis) return null;
    return recommend(analysis.criteria, analysis.tiles, analysis.mitosisScores, settings);
  }, [analysis, settings]);
  const threshold = thresholdFor(settings);

  const updateSettings = (s: RecommendationSettings) => {
    setSettings(s);
    setSettingsVersion((v) => v + 1);
  };

  const tiles = analysis?.tiles ?? [];
  const tileById = useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles]);
  const tileAt = (col: number, row: number) => tiles.find((t) => t.col === col && t.row === row);
  const hpfTile: Tile | undefined = hpfTileId ? tileById.get(hpfTileId) : undefined;
  const selectedCell = rec?.cells.find((c) => c.id === selectedCellId) ?? analysis?.mitosisScores.find((c) => c.id === selectedCellId);

  // Process 2: [human select] local -> [tool translate] local_view
  const selectLocal = (r: Region) => {
    setSelectedLocalId(r.id);
    setHpfTileId(undefined);
    setSelectedCellId(undefined);
    setLevel('local');
    fit(r);
  };
  // Process 2: [human select] hpf -> [tool translate] hpf_view
  const selectHpf = (r: Region) => {
    if (r.localId) setSelectedLocalId(r.localId);
    goToHpfTile(r.tileIds[0]);
  };
  // Process 6: [human select] next hpf -> [tool translate] hpf_view_2
  const goToHpfTile = (tileId: string) => {
    const t = tileById.get(tileId);
    if (!t) return;
    setHpfTileId(t.id);
    setSelectedCellId(undefined);
    setLevel('hpf');
    fit(t, 0.98);
  };
  const onEdge = (dc: number, dr: number) => {
    if (!hpfTile) return;
    const t = tileAt(hpfTile.col + dc, hpfTile.row + dr);
    if (t) goToHpfTile(t.id);
  };
  // Process 3: [human select] cell -> [tool translate] cell_view
  const selectCell = (c: MitosisDetection) => {
    setSelectedCellId(c.id);
    setEvidenceState('idle');
    if (!hpfTileId || hpfTileId !== c.tileId) setHpfTileId(c.tileId);
    setLevel('cell');
    fit({ x: c.x - 60, y: c.y - 60, w: 120, h: 120 }, 1);
  };
  // Process 3: [human evaluate] -> mitosis_judgment
  const judge = async (j: MitosisJudgment | null) => {
    if (!scan || !selectedCellId) return;
    setJudgments(await api.judge(scan.id, selectedCellId, j));
  };
  // Process 4: [human select] evidence_request -> [tool compose] evidence_card
  const explain = async () => {
    if (!scan || !selectedCellId) return;
    setEvidenceState('loading');
    try {
      const card = await api.evidence(scan.id, selectedCellId);
      setEvidence((e) => ({ ...e, [card.cellId]: card }));
      setEvidenceState('idle');
    } catch {
      setEvidenceState('error');
    }
  };

  const goOverview = () => {
    if (!scan) return;
    setLevel('overview');
    setSelectedLocalId(undefined);
    setHpfTileId(undefined);
    setSelectedCellId(undefined);
    fit({ x: 0, y: 0, w: scan.width, h: scan.height }, 0.96);
  };
  const backToLocal = () => {
    const l = rec?.local.find((x) => x.id === selectedLocalId);
    if (l) selectLocal(l);
    else goOverview();
  };
  const backToHpf = () => hpfTileId && goToHpfTile(hpfTileId);

  const newSynthetic = async () => {
    setBusy(true);
    try {
      const s = await api.synthetic();
      setScans(await api.listScans());
      await openScan(s.id);
    } finally {
      setBusy(false);
    }
  };
  const uploadFile = async (f: File) => {
    setBusy(true);
    try {
      const s = await api.upload(f);
      setScans(await api.listScans());
      await openScan(s.id);
    } finally {
      setBusy(false);
    }
  };

  const currentHpfRec = rec?.hpf.find((h) => h.tileIds[0] === hpfTileId);
  const cellsInField = rec && hpfTile ? rec.cells.filter((c) => c.tileId === hpfTile.id).sort((a, b) => b.probability - a.probability) : [];
  const localRec = rec?.local.find((l) => l.id === selectedLocalId);
  const judgedCount = Object.values(judgments).filter((j) => j === 'mitotic').length;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">Mitosis examination</span>
        <div className="spacer" />
        <select value={scan?.id ?? ''} onChange={(e) => e.target.value && openScan(e.target.value)}>
          <option value="">Open scan…</option>
          {scans.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button onClick={newSynthetic} disabled={busy}>
          New synthetic scan
        </button>
        <label className="filebtn">
          Upload scan
          <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])} />
        </label>
      </header>

      {!scan ? (
        <div className="empty">
          <p>Open a scan, generate a synthetic H&amp;E scan, or upload an image to begin.</p>
          {busy && <p className="muted">Preparing scan…</p>}
        </div>
      ) : (
        <main>
          <aside className="left">
            {status && status.state !== 'done' && !analysis && <PipelineProgress status={status} onRetry={() => api.analyze(scan.id).then(setStatus)} />}
            {rec && (
              <>
                <label className="toggle card">
                  <input type="checkbox" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} />
                  <span>AI recommendations</span>
                  <span className="muted"> · {rec.cells.length} suspected mitoses</span>
                </label>
                {aiEnabled && (
                  <>
                    <RecommendationList
                      rec={rec}
                      version={settingsVersion}
                      selectedLocalId={selectedLocalId}
                      selectedHpfId={currentHpfRec?.id}
                      onSelectLocal={selectLocal}
                      onSelectHpf={selectHpf}
                    />
                    <SettingsPanel settings={settings} onChange={updateSettings} threshold={threshold} />
                    <CriteriaTable criteria={analysis!.criteria} threshold={threshold} hpf={rec.hpf} />
                  </>
                )}
              </>
            )}
          </aside>

          <section className="center">
            <nav className="crumbs">
              <button onClick={goOverview} className={level === 'overview' ? 'cur' : ''}>
                Overview
              </button>
              {selectedLocalId && (
                <>
                  ›
                  <button onClick={backToLocal} className={level === 'local' ? 'cur' : ''}>
                    Local {localRec ? `#${localRec.rank}` : ''}
                  </button>
                </>
              )}
              {hpfTile && (
                <>
                  ›
                  <button onClick={backToHpf} className={level === 'hpf' ? 'cur' : ''}>
                    HPF {currentHpfRec ? `#${currentHpfRec.rank}` : hpfTile.id}
                  </button>
                </>
              )}
              {level === 'cell' && <> › <span className="cur">Cell</span></>}
              <span className="spacer" />
              <span className="muted">
                zoom {(view.scale * 100).toFixed(0)}% · confirmed mitoses: {judgedCount}
              </span>
            </nav>
            <Viewer
              scan={scan}
              view={view}
              onView={setView}
              onSize={(w, h) => (size.current = { w, h })}
              level={level}
              aiEnabled={aiEnabled && !!rec}
              local={rec?.local ?? []}
              hpf={rec?.hpf ?? []}
              cells={rec?.cells ?? []}
              judgments={judgments}
              selectedLocalId={selectedLocalId}
              currentHpfTile={hpfTile}
              selectedCellId={selectedCellId}
              onSelectLocal={selectLocal}
              onSelectHpf={selectHpf}
              onSelectCell={selectCell}
              onEdge={onEdge}
              edgeAvailable={(dc, dr) => !!hpfTile && !!tileAt(hpfTile.col + dc, hpfTile.row + dr)}
            />
            {/* Process 6: numbered navigation cues to remote HPF recommendations */}
            {aiEnabled && rec && (level === 'hpf' || level === 'cell') && (
              <div className="cues">
                <span className="muted">Jump to HPF:</span>
                {rec.hpf.map((h) => (
                  <button
                    key={h.id}
                    className={h.tileIds[0] === hpfTileId ? 'cur' : ''}
                    title={h.explanation}
                    onClick={() => selectHpf(h)}
                  >
                    {h.rank}
                  </button>
                ))}
              </div>
            )}
          </section>

          <aside className="right">
            {level === 'overview' && rec && aiEnabled && (
              <div className="card">
                <h3>Overview</h3>
                <p>Select a numbered Local region on the scan (or in the list) to zoom in.</p>
              </div>
            )}
            {level === 'local' && localRec && (
              <div className="card">
                <h3>Local region #{localRec.rank}</h3>
                <p>{localRec.explanation}</p>
                <p className="muted">Select a numbered High-Power Field to inspect it.</p>
              </div>
            )}
            {level === 'hpf' && hpfTile && (
              <div className="card">
                <h3>High-Power Field {currentHpfRec ? `#${currentHpfRec.rank}` : `(${hpfTile.id})`}</h3>
                {currentHpfRec ? <p>{currentHpfRec.explanation}</p> : <p className="muted">Not among the recommended fields.</p>}
                <h4>Suspected cells</h4>
                {cellsInField.length === 0 && <p className="muted">None above the current sensitivity.</p>}
                <ul className="celllist">
                  {cellsInField.map((c) => (
                    <li key={c.id}>
                      <button onClick={() => selectCell(c)}>
                        {Math.round(c.probability * 100)}% <span className={`jtag ${judgments[c.id] ?? ''}`}>{judgments[c.id]?.replace('_', '-') ?? 'unreviewed'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="muted">Use the arrows at the viewport edge for adjacent fields, or the numbers below to jump.</p>
              </div>
            )}
            {level === 'cell' && selectedCell && (
              <CellPanel
                cell={selectedCell}
                judgment={judgments[selectedCell.id]}
                onJudge={judge}
                evidence={evidence[selectedCell.id]}
                evidenceState={evidenceState}
                onExplain={explain}
                onBack={backToHpf}
              />
            )}
          </aside>
        </main>
      )}
    </div>
  );
}
