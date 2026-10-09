import { useCallback, useEffect, useMemo, useState } from 'react';
import type { OFBS, Session } from '../../shared/types.ts';
import { extractPath } from '../../shared/graph.ts';
import { api } from './api.ts';
import { Canvas, type Pending } from './Canvas.tsx';
import { CreatePopover, ExtendPopover } from './Popovers.tsx';
import { FinalPanel, FocusPanel, OverviewPanel } from './Panels.tsx';

type Pt = { x: number; y: number };
type PanelMode = 'overview' | 'focus' | 'final';
type Popover =
  | { kind: 'create'; world: Pt; screen: Pt }
  | { kind: 'extend'; sourceId: string; distance: number; world: Pt; screen: Pt };

let pendingSeq = 0;

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [panel, setPanel] = useState<PanelMode>('overview');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [popover, setPopover] = useState<Popover | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { api.session().then(setSession).catch((e) => setToast(e.message)); }, []);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); } }, [toast]);

  const map = session?.idea_map ?? { ideas: [], edges: [] };
  const finalVersions = session?.final_solution ?? [];
  const finalSourceId = finalVersions.at(-1)?.sourceIdeaId ?? null;

  // Process 7, [tool_1 extract]
  const focusedPath = useMemo(
    () => (focusedId && panel === 'focus' ? extractPath(map, focusedId) : null),
    [map, focusedId, panel],
  );
  const pathIds = useMemo(() => new Set(focusedPath?.ideas.map((i) => i.id) ?? []), [focusedPath]);

  /** Runs a generative request with a placeholder node, error state, and retry. */
  const runGeneration = useCallback((at: Pt, label: string, sourceId: string | undefined, call: () => Promise<{ session: Session }>) => {
    const key = `p${++pendingSeq}`;
    const attempt = () => {
      setPending((ps) => [...ps.filter((p) => p.key !== key), { key, ...at, label, sourceId }]);
      call()
        .then((r) => {
          setSession(r.session);
          setPending((ps) => ps.filter((p) => p.key !== key));
        })
        .catch((e) => setPending((ps) => ps.map((p) => (p.key === key ? { ...p, error: e.message, retry: attempt } : p))));
    };
    attempt();
  }, []);

  if (!session) return <div className="loading-screen">Loading…</div>;
  if (!session.design_task) return <TaskScreen onStarted={setSession} />;

  const focusIdea = (id: string) => { setFocusedId(id); setPanel('focus'); };

  return (
    <div className="app">
      <header>
        <div className="brand">System X</div>
        <div className="task" title={session.design_task}><span className="muted">Design task:</span> {session.design_task}</div>
        <div className="legend">
          <span className="dot ai" /> AI <span className="dot human" /> Human
          <span className="muted">· solid edge = target distance, dashed* = computed</span>
        </div>
        <button onClick={() => setPanel('overview')} className={panel === 'overview' ? 'on' : ''}>Overview</button>
        <button disabled={!finalVersions.length} onClick={() => setPanel('final')} className={panel === 'final' ? 'on' : ''}>Final concept</button>
        <button onClick={async () => {
          if (!confirm('Start a new design task? The current design space will be cleared.')) return;
          setPending([]); setFocusedId(null); setPanel('overview');
          setSession(await api.reset());
        }}>New task</button>
      </header>
      <main>
        <div className="canvas-wrap">
          <Canvas
            map={map}
            pending={pending}
            focusedId={panel === 'focus' ? focusedId : null}
            pathIds={pathIds}
            finalSourceId={finalSourceId}
            // Process 6, [human specify] overview_mode
            onBackgroundClick={() => { setPopover(null); setPanel('overview'); }}
            onBackgroundDoubleClick={(world, screen) => setPopover({ kind: 'create', world, screen })}
            // Process 7, [human select] focused_idea
            onNodeClick={(id) => { setPopover(null); focusIdea(id); }}
            // Processes 4/5, [human select] source + drag to set target_distance
            onExtend={(sourceId, distance, world, screen) => setPopover({ kind: 'extend', sourceId, distance, world, screen })}
            onNodeMove={(id, p) => {
              setSession((s) => s && { ...s, idea_map: { ...s.idea_map, ideas: s.idea_map.ideas.map((i) => (i.id === id ? { ...i, ...p } : i)) } });
              api.move(id, p).catch(() => {});
            }}
            onDismissPending={(key) => setPending((ps) => ps.filter((p) => p.key !== key))}
          />
          <div className="hint">
            Double-click empty space: new idea · Double-click an idea, move away, click: extend by analogy ·
            Click an idea: its path · Click empty space: overview · Drag: pan · Wheel: zoom
          </div>
          {popover?.kind === 'create' && (
            <CreatePopover
              screen={popover.screen}
              onClose={() => setPopover(null)}
              onAI={() => { // Process 2
                setPopover(null);
                runGeneration(popover.world, 'Generating new idea…', undefined, () => api.standaloneAI(popover.world));
              }}
              onHuman={async (idea: OFBS) => { // Process 3
                try { setSession((await api.standaloneHuman(idea, popover.world)).session); setPopover(null); }
                catch (e) { setToast((e as Error).message); }
              }}
            />
          )}
          {popover?.kind === 'extend' && (() => {
            const source = map.ideas.find((i) => i.id === popover.sourceId);
            if (!source) return null;
            return (
              <ExtendPopover
                screen={popover.screen}
                source={source}
                distance={popover.distance}
                onClose={() => setPopover(null)}
                onAI={(d) => { // Process 4
                  setPopover(null);
                  runGeneration(popover.world, `Generating analogy at d ${d.toFixed(2)}…`, source.id,
                    () => api.deriveAI(source.id, d, popover.world));
                }}
                onHuman={(idea) => { // Process 5
                  setPopover(null);
                  runGeneration(popover.world, 'Embedding ideas and computing distance…', source.id, async () => {
                    const r = await api.deriveHuman(source.id, idea, popover.world);
                    setToast(`Computed analogical distance: ${r.computed_distance?.toFixed(2)}`);
                    return r;
                  });
                }}
              />
            );
          })()}
        </div>
        <aside>
          {panel === 'overview' && <OverviewPanel map={map} onFocus={focusIdea} />}
          {panel === 'focus' && focusedPath && focusedId && (
            <FocusPanel
              path={focusedPath}
              focusedId={focusedId}
              onFocus={focusIdea}
              isFinalSource={finalSourceId === focusedId}
              onChoose={async () => { // Process 8
                if (finalVersions.length && !confirm('Replace the current final concept (and its versions) with this idea?')) return;
                setSession(await api.chooseFinal(focusedId));
                setPanel('final');
              }}
            />
          )}
          {panel === 'final' && finalVersions.length > 0 && (
            <FinalPanel versions={finalVersions} map={map} onFocus={focusIdea}
              onSave={async (v) => { setSession(await api.saveFinal(v)); }} />
          )}
        </aside>
      </main>
      {toast && <div className="toast" onClick={() => setToast(null)}>{toast}</div>}
    </div>
  );
}

/** Process 1: the designer enters design_task and starts generation. */
function TaskScreen({ onStarted }: { onStarted: (s: Session) => void }) {
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setError(null);
    try { onStarted(await api.initialize(task.trim())); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="task-screen">
      <h1>System X</h1>
      <p className="muted">Explore a conceptual design space with object–function–behavior–structure ideas, AI generation, and analogies at adjustable distances.</p>
      <label htmlFor="task">Conceptual design task</label>
      <textarea id="task" rows={4} value={task} disabled={busy} onChange={(e) => setTask(e.target.value)}
        placeholder="e.g. Design a device that helps elderly people carry groceries up stairs." />
      <button className="primary" disabled={!task.trim() || busy} onClick={start}>
        {busy ? <><span className="spinner inline" /> Generating four starting ideas…</> : 'Start generation'}
      </button>
      {error && <div className="error">{error} <button onClick={start}>Retry</button></div>}
    </div>
  );
}
