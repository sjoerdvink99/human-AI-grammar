import { useCallback, useEffect, useState } from 'react';
import { api, type FullState } from './api';
import { SceneView, type Ghost } from './SceneView';
import { ScanPanel } from './panels/ScanPanel';
import { AskPanel, NotesPanel } from './panels/AskPanel';
import { DirectPanel, type DirectState } from './panels/DirectPanel';
import { VoicePanel } from './panels/VoicePanel';
import { InspectPanel } from './panels/InspectPanel';

const TABS = [
  ['scan', 'Scan & locate', 'P1–P2'],
  ['ask', 'Ask', 'P4–P6'],
  ['notes', 'Notes', 'P3'],
  ['direct', 'By hand', 'P7'],
  ['voice', 'Voice command', 'P8–P14'],
  ['inspect', 'Inspect', 'P15–P16'],
] as const;
type Tab = (typeof TABS)[number][0];

export function App() {
  const [st, setSt] = useState<FullState | null>(null);
  const [tab, setTab] = useState<Tab>('scan');
  const [showPoints, setShowPoints] = useState(true);
  const [viewRequest, setViewRequest] = useState(0);
  const [ds, setDs] = useState<DirectState>({});
  const [inspectId, setInspectId] = useState<string>();
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [highlight, setHighlight] = useState<string[] | undefined>();

  const refresh = useCallback(() => {
    api.state().then(setSt).catch(() => undefined);
  }, []);
  useEffect(refresh, [refresh]);

  if (!st) return <div className="loading">Connecting to server…</div>;
  const g = st.graph;

  // view overlays depend on the active process
  const view =
    tab === 'direct'
      ? {
          candidates: ds.candidates,
          selectedId: ds.objectId,
          mode: (ds.objectId ? 'target' : 'select') as 'select' | 'target',
          target: ds.target,
          onPickObject: (id: string) => ds.candidates?.includes(id) && setDs({ ...ds, objectId: id, target: undefined }),
          onPickFloor: (p: [number, number]) => setDs({ ...ds, target: { position: p, yawDeg: ds.target?.yawDeg ?? g?.objects.find((o) => o.id === ds.objectId)?.yawDeg ?? 0 } }),
        }
      : tab === 'voice'
        ? { candidates: highlight, mode: 'select' as const, ghosts }
        : { selectedId: inspectId, mode: 'select' as const, onPickObject: (id: string) => (setInspectId(id), setTab('inspect')) };

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">room scene graph · {g ? `r10 v${g.version} · ${g.objects.length} objects` : 'no scene yet'}</span>
        <div className="spacer" />
        <label className="toggle">
          <input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} /> points
        </label>
        <button className="secondary" onClick={() => setViewRequest((v) => v + 1)}>{st.userPose ? 'My view' : 'Reset view'}</button>
        <button className="secondary" onClick={async () => { if (confirm('Discard the scene and start over?')) { await api.reset(); setInspectId(undefined); setDs({}); refresh(); } }}>Reset</button>
      </header>
      <aside className="left">
        <nav>
          {TABS.map(([id, name, ps]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} disabled={id !== 'scan' && !g}>
              {name}
              <small>{ps}</small>
            </button>
          ))}
        </nav>
        {tab === 'scan' && <ScanPanel st={st} refresh={refresh} />}
        {tab === 'ask' && <AskPanel st={st} refresh={refresh} />}
        {tab === 'notes' && <NotesPanel st={st} refresh={refresh} />}
        {tab === 'direct' && <DirectPanel st={st} refresh={refresh} ds={ds} setDs={setDs} />}
        {tab === 'voice' && <VoicePanel st={st} refresh={refresh} setGhosts={setGhosts} setHighlight={setHighlight} />}
        {tab === 'inspect' && <InspectPanel st={st} refresh={refresh} selectedId={inspectId} clear={() => setInspectId(undefined)} />}
      </aside>
      <main>
        {!g && <div className="empty">Capture or upload a scan and reconstruct it to see the scene here.</div>}
        <SceneView graph={g} userPose={st.userPose} showPoints={showPoints} viewRequest={viewRequest} {...view} />
      </main>
      <aside className="right">
        <h3>Scene graph (r10)</h3>
        {g ? (
          <>
            <ul className="outline">
              {g.objects.map((o) => (
                <li key={o.id} className={o.id === inspectId ? 'on' : ''} onClick={() => (setInspectId(o.id), setTab('inspect'))}>
                  <span className="swatch" style={{ background: o.color }} />
                  <b>{o.id}</b> <span className="muted">{o.source === 'generated' ? '✦' : ''}</span>
                  <ul>
                    {g.edges.filter((e) => e.from === o.id).map((e, i) => (
                      <li key={i} className="muted">{e.relation.replace('_', ' ')} → {e.to}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            <div className="muted small">versions: {st.graphHistory.map((v) => `v${v}`).join(' → ')}</div>
          </>
        ) : (
          <p className="muted">—</p>
        )}
        {st.pinnedIdea && (
          <div className="pinned small"><b>Selected idea</b><br />{st.pinnedIdea}</div>
        )}
        {st.notes.length > 0 && (
          <>
            <h4>Notes (r13)</h4>
            <ul className="small">{st.notes.map((n) => <li key={n.id}>{n.text}</li>)}</ul>
          </>
        )}
        <h4>Model calls</h4>
        <ul className="log small">
          {[...st.modelLog].reverse().slice(0, 12).map((m, i) => (
            <li key={i} className={m.ok ? '' : 'error'} title={m.error}>{m.role} · {(m.ms / 1000).toFixed(1)}s</li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
