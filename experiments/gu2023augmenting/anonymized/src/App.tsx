import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AnalysisResult,
  Criteria,
  DEFAULT_CRITERIA,
  Judgement,
  Region,
  RegionRank,
  RegionSet,
  SessionStatus,
  Snapshot,
  SnapshotLayer,
} from '../shared/types.ts';
import { rankRegions, selectRegions } from '../shared/tools.ts';
import { api } from './lib/api.ts';
import { composeSnapshot } from './lib/snapshot.ts';
import { RegionView } from './components/RegionView.tsx';
import { CriteriaPanel, ReviewControls, SnapshotPanel, TablePanel } from './components/Panels.tsx';

interface Version {
  version: number;
  criteria: Criteria; // r21 (v1 uses the defaults)
  regions: RegionSet; // r7, r8, r9 at this version
  ranks: RegionRank[]; // r10 at this version
}

interface Nav {
  coarse: Region | null; // r12
  medium: Region | null; // r14 / r22
  fine: Region | null; // r16
}

type Tab = 'jump' | 'table' | 'criteria' | 'snapshots' | 'reviews';

export default function App() {
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [grid, setGrid] = useState(4);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('s');
    if (id) api.get(id).then(setSession).catch(() => history.replaceState(null, '', '/'));
  }, []);

  // poll while process 1 runs
  useEffect(() => {
    if (!session || session.status !== 'running') return;
    const t = setInterval(() => api.get(session.id).then(setSession).catch((e) => setError(String(e))), 1200);
    return () => clearInterval(t);
  }, [session?.id, session?.status]);

  const start = async (p: Promise<SessionStatus>) => {
    setError(null);
    try {
      const s = await p;
      history.replaceState(null, '', `?s=${s.id}`);
      setSession(s);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!session) return <Start grid={grid} setGrid={setGrid} error={error} onFile={(f) => start(api.upload(f, grid))} onSample={() => start(api.sample(grid))} />;
  if (session.status !== 'done' || !session.result)
    return (
      <Progress
        session={session}
        onRetry={() => start(api.rerun(session.id))}
        onNew={() => {
          history.replaceState(null, '', '/');
          setSession(null);
        }}
      />
    );
  return (
    <Workspace
      key={session.id + session.result.tiles.length + session.steps.map((s) => s.detail).join()}
      session={session}
      result={session.result}
      onRerun={() => start(api.rerun(session.id))}
      onNew={() => {
        history.replaceState(null, '', '/');
        setSession(null);
      }}
    />
  );
}

function Start({ grid, setGrid, error, onFile, onSample }: { grid: number; setGrid: (g: number) => void; error: string | null; onFile: (f: File) => void; onSample: () => void }) {
  const [drag, setDrag] = useState(false);
  return (
    <div className="start">
      <h1>Tile Triage</h1>
      <p className="sub">Upload a large image. Three AI models score its tiles; you then zoom from coarse to fine through the regions they propose, review them, and make snapshots.</p>
      <label
        className={`drop ${drag ? 'drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
      >
        <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        <b>Drop an image here</b> or click to choose (PNG, JPEG, TIFF, WebP)
      </label>
      <div className="row center">
        <span>Tile grid</span>
        {[4, 5, 6].map((g) => (
          <button key={g} className={grid === g ? 'active' : ''} onClick={() => setGrid(g)}>
            {g}×{g}
          </button>
        ))}
        <span className="muted">·</span>
        <button onClick={onSample}>Use sample image</button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function Progress({ session, onRetry, onNew }: { session: SessionStatus; onRetry: () => void; onNew: () => void }) {
  return (
    <div className="start">
      <h2>Analysing {session.image?.name}</h2>
      {session.image && <img className="progress-img" src={session.image.url} alt="" />}
      <ol className="steps">
        {session.steps.map((s) => (
          <li key={s.key} className={s.status}>
            <span className="dot" /> {s.label} {s.detail && <small>{s.detail}</small>}
          </li>
        ))}
      </ol>
      <p className="muted">Model provider: {session.provider}. Model steps can take a minute each.</p>
      {session.status === 'error' && (
        <div className="row center">
          <p className="error">{session.error}</p>
          <button className="primary" onClick={onRetry}>
            Retry
          </button>
          <button onClick={onNew}>New image</button>
        </div>
      )}
    </div>
  );
}

function Workspace({ session, result, onRerun, onNew }: { session: SessionStatus; result: AnalysisResult; onRerun: () => void; onNew: () => void }) {
  const { image, grid } = result;
  const aspect = image.width / image.height;
  const [versions, setVersions] = useState<Version[]>([{ version: 1, criteria: DEFAULT_CRITERIA, regions: result.regions, ranks: result.ranks }]);
  const [current, setCurrent] = useState(1);
  const [nav, setNav] = useState<Nav>({ coarse: null, medium: null, fine: null });
  const [judgements, setJudgements] = useState<Record<string, Judgement>>({});
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('table');
  const [heat, setHeat] = useState(false);
  const [hover, setHover] = useState<string | null>(null);

  const ver = versions.find((v) => v.version === current)!;
  const rankMap = useMemo(() => new Map(ver.ranks.map((r) => [r.regionId, r.rank])), [ver]);
  const rankOf = useCallback((id: string) => rankMap.get(id), [rankMap]);
  const descMap = useMemo(() => new Map(result.descriptions.map((d) => [d.regionId, d.text])), [result]);
  const byRank = (rs: Region[]) => [...rs].sort((a, b) => (rankOf(a.id) ?? 99) - (rankOf(b.id) ?? 99));
  const within = (outer: Region, rs: Region[]) =>
    rs.filter((r) => r.row >= outer.row && r.col >= outer.col && r.row + r.span <= outer.row + outer.span && r.col + r.span <= outer.col + outer.span);

  // Process 5: [tool select] + [tool rank] with the human's criteria (r21) -> r7_n, r8_n, r9_n, r10_n
  const applyCriteria = (c: Criteria) => {
    const version = Math.max(...versions.map((v) => v.version)) + 1;
    const regions = selectRegions(result.table, grid, c, version);
    setVersions([...versions, { version, criteria: c, regions, ranks: rankRegions(regions) }]);
    setCurrent(version);
  };

  // Process 2: pick coarse (r12) -> r13; pick medium (r14) -> r15. Process 3: pick fine (r16) -> r17.
  const pickCoarse = (r: Region) => setNav({ coarse: r, medium: null, fine: null });
  const pickMedium = (r: Region) => setNav((n) => ({ ...n, medium: r, fine: null }));
  const pickFine = (r: Region) => setNav((n) => ({ ...n, fine: r }));
  // Process 6: from r15, pick another medium candidate (r22) -> r15_2
  const jumpMedium = (r: Region) => {
    const parent = nav.coarse && within(nav.coarse, [r]).length ? nav.coarse : ver.regions.coarse.find((c) => c.id === r.parentId) ?? nav.coarse;
    setNav({ coarse: parent, medium: r, fine: null });
  };

  const makeSnapshot = async (layer: SnapshotLayer) => {
    if (!nav.fine) return;
    setBusy(true);
    try {
      const s = await composeSnapshot(nav.fine, image, result.priorities, grid, layer, descMap.get(nav.fine.id) ?? '');
      setSnapshots((prev) => [s, ...prev]);
    } finally {
      setBusy(false);
    }
  };

  const crop = (r: Region, max = 1400) => api.cropUrl(session.id, r, max);
  const stage = nav.fine ? 'fine' : nav.medium ? 'medium' : nav.coarse ? 'coarse' : 'overview';
  const hoverTile = hover?.startsWith('fine_') ? hover.replace('fine_', 't_') : null;

  const regionList = (rs: Region[], onPick: (r: Region) => void, selected?: Region | null) =>
    rs.length === 0 ? (
      <p className="hint">No candidates at this level for the current criteria. Loosen them in the Criteria tab.</p>
    ) : (
      <ul className="region-list">
        {byRank(rs).map((r) => (
          <li key={r.id} className={`${selected?.id === r.id ? 'selected' : ''} ${hover === r.id ? 'hover' : ''}`} onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)}>
            <button onClick={() => onPick(r)}>
              <span className="rank">#{rankOf(r.id)}</span>
              <span className="desc">{descMap.get(r.id)}</span>
              {judgements[r.id] && <span className={`tag judge-${judgements[r.id]}`}>{judgements[r.id]}</span>}
            </button>
          </li>
        ))}
      </ul>
    );

  const counts = (v: Version) => `${v.regions.coarse.length}/${v.regions.medium.length}/${v.regions.fine.length}`;

  return (
    <div className="app">
      <header>
        <h1>Tile Triage</h1>
        <span className="muted">
          {image.name} · {image.width}×{image.height}px · {grid}×{grid} tiles · candidates v{current} ({counts(ver)} coarse/medium/fine) · provider {session.provider}
        </span>
        <span className="spacer" />
        <button onClick={onRerun} title="Regenerate all model outputs for this image">
          ↻ Re-run analysis
        </button>
        <button onClick={onNew}>New image</button>
      </header>
      <main>
        <section className="left">
          <div className="pane-head">
            <h3>Overview</h3>
            <label className="row small">
              <input type="checkbox" checked={heat} onChange={(e) => setHeat(e.target.checked)} /> priority heatmap
            </label>
          </div>
          <RegionView
            src={image.url}
            win={{ row: 0, col: 0, span: grid }}
            aspect={aspect}
            candidates={ver.regions.coarse}
            rankOf={rankOf}
            selectedId={nav.coarse?.id}
            hoverId={hover}
            onHover={setHover}
            onPick={pickCoarse}
            heat={heat ? result.priorities : null}
            extraOutline={nav.medium && !nav.fine ? nav.medium : nav.fine}
          />
          <h4>Coarse regions</h4>
          {regionList(ver.regions.coarse, pickCoarse, nav.coarse)}
        </section>

        <section className="center">
          <nav className="crumbs">
            <button onClick={() => setNav({ coarse: null, medium: null, fine: null })}>Overview</button>
            {nav.coarse && (
              <>
                › <button onClick={() => setNav({ coarse: nav.coarse, medium: null, fine: null })}>Coarse #{rankOf(nav.coarse.id) ?? '–'}</button>
              </>
            )}
            {nav.medium && (
              <>
                › <button onClick={() => setNav({ ...nav, fine: null })}>Medium #{rankOf(nav.medium.id) ?? '–'}</button>
              </>
            )}
            {nav.fine && <> › <b>Fine #{rankOf(nav.fine.id) ?? '–'}</b></>}
          </nav>

          {stage === 'overview' && <p className="hint big">Pick a coarse region on the overview or from the list to zoom in.</p>}

          {stage === 'coarse' && nav.coarse && (
            <>
              <RegionView src={crop(nav.coarse)} win={nav.coarse} aspect={aspect} candidates={ver.regions.medium} rankOf={rankOf} hoverId={hover} onHover={setHover} onPick={pickMedium} heat={heat ? result.priorities : null} />
              <p className="desc-main">{descMap.get(nav.coarse.id)}</p>
              <h4>Medium regions inside</h4>
              {regionList(within(nav.coarse, ver.regions.medium), pickMedium)}
            </>
          )}

          {stage === 'medium' && nav.medium && (
            <>
              <RegionView src={crop(nav.medium)} win={nav.medium} aspect={aspect} candidates={ver.regions.fine} rankOf={rankOf} hoverId={hover} onHover={setHover} onPick={pickFine} heat={heat ? result.priorities : null} />
              <p className="desc-main">{descMap.get(nav.medium.id)}</p>
              <h4>Fine regions inside</h4>
              {regionList(within(nav.medium, ver.regions.fine), pickFine)}
            </>
          )}

          {stage === 'fine' && nav.fine && (
            <>
              <RegionView src={crop(nav.fine, 1600)} win={nav.fine} aspect={aspect} candidates={[]} rankOf={rankOf} />
              <p className="desc-main">{descMap.get(nav.fine.id)}</p>
              <h4>Your judgement</h4>
              <ReviewControls value={judgements[nav.fine.id]} onJudge={(j) => setJudgements({ ...judgements, [nav.fine!.id]: j })} />
              <h4>Other fine regions in this medium region</h4>
              {nav.medium && regionList(within(nav.medium, ver.regions.fine), pickFine, nav.fine)}
            </>
          )}
        </section>

        <section className="right">
          <div className="tabs">
            {(
              [
                ['jump', 'Jump'],
                ['table', 'Table'],
                ['criteria', 'Criteria'],
                ['snapshots', `Snapshots (${snapshots.length})`],
                ['reviews', `Reviews (${Object.keys(judgements).length})`],
              ] as [Tab, string][]
            ).map(([k, l]) => (
              <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
          <div className="tab-body">
            {tab === 'jump' &&
              (nav.medium ? (
                <>
                  <p className="hint">All medium regions, by rank. Jump to another one without going back up.</p>
                  {regionList(ver.regions.medium, jumpMedium, nav.medium)}
                </>
              ) : (
                <p className="hint">Open a medium region first; then you can jump between medium regions here.</p>
              ))}
            {tab === 'table' && <TablePanel table={result.table} hoverTile={hoverTile} onHoverTile={(id) => setHover(id ? id.replace('t_', 'fine_') : null)} />}
            {tab === 'criteria' && (
              <CriteriaPanel
                initial={ver.criteria}
                onApply={applyCriteria}
                versions={versions.map((v) => ({ version: v.version, criteria: v.criteria, counts: counts(v) }))}
                current={current}
                onSwitch={setCurrent}
              />
            )}
            {tab === 'snapshots' && <SnapshotPanel fine={nav.fine} onCompose={makeSnapshot} snapshots={snapshots} busy={busy} />}
            {tab === 'reviews' && (
              <div>
                {Object.keys(judgements).length === 0 ? (
                  <p className="hint">Judge fine regions to collect reviews here.</p>
                ) : (
                  <>
                    <ul className="region-list">
                      {Object.entries(judgements).map(([id, j]) => (
                        <li key={id}>
                          <span className={`tag judge-${j}`}>{j}</span> {descMap.get(id)}
                        </li>
                      ))}
                    </ul>
                    <a
                      className="button"
                      download={`reviews-${session.id}.json`}
                      href={`data:application/json,${encodeURIComponent(JSON.stringify({ image: image.name, judgements }, null, 2))}`}
                    >
                      Download reviews (JSON)
                    </a>
                  </>
                )}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
