import { useEffect, useMemo, useState } from 'react';
import type { CompareSelection, LabelRecord, MomentSelection, SessionState, TimeSelection } from '../shared/types.ts';
import { derive, executeCompare, executeMoment, participantsOf, selectWindow, sessionDuration } from '../shared/tool2.ts';
import { api } from './api.ts';
import { colorFor } from './util.ts';
import { DataPanel } from './panels/DataPanel.tsx';
import { AnnotationPanel } from './panels/AnnotationPanel.tsx';
import { Timeline } from './views/Timeline.tsx';
import { VideoView } from './views/VideoView.tsx';
import { ViewsGrid } from './views/ViewsGrid.tsx';
import { DetailView } from './views/DetailView.tsx';
import { MomentView } from './views/MomentView.tsx';
import { CompareGallery } from './views/CompareGallery.tsx';

export function App() {
  const [s, setS] = useState<SessionState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [armed, setArmed] = useState<string | null>(null); // P1: category armed for assignment
  const [selection, setSelection] = useState<TimeSelection | null>(null); // r18
  const [tab, setTab] = useState<'full' | 'window'>('full');
  const [compareFull, setCompareFull] = useState<CompareSelection[]>([]); // r20
  const [compareWindow, setCompareWindow] = useState<CompareSelection[]>([]); // r22
  const [moment, setMoment] = useState<MomentSelection | null>(null); // r24

  useEffect(() => {
    api.state().then(setS).catch((e) => setError(String(e)));
  }, []);

  const run = async (label: string, fn: () => Promise<SessionState>) => {
    setBusy(label);
    setError(null);
    try {
      setS(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const participants = useMemo(() => (s ? participantsOf(s) : []), [s]);
  const color = useMemo(() => colorFor(participants), [participants]);
  const duration = useMemo(() => (s ? Math.max(1, sessionDuration(s)) : 1), [s]);
  // P4, P5, P6, P7-tail: r7/r8, r10, r11/r12, r15/r16 over the whole session
  const full = useMemo(() => (s ? derive(s) : null), [s]);
  // P8: tool_2 select -> r8_2 … r16_2 + r19
  const selected = useMemo(() => (s && selection ? selectWindow(s, selection) : null), [s, selection]);
  // P9 / P10: tool_2 execute -> r21* / r23*
  const cardsFull = useMemo(() => (s ? executeCompare(s, compareFull) : []), [s, compareFull]);
  const cardsWindow = useMemo(
    () => (s && selected ? executeCompare(s, compareWindow, selected.detail.window) : []),
    [s, selected, compareWindow],
  );
  // P11: tool_2 execute -> r25
  const momentModel = useMemo(() => (s && moment ? executeMoment(s, moment) : null), [s, moment]);

  if (!s || !full) return <div className="loading">{error ?? 'Loading…'}</div>;

  const saveAnnotations = (patch: Partial<Pick<SessionState, 'categories' | 'labels' | 'episodes'>>) => {
    setS({ ...s, ...patch }); // optimistic
    api.annotations(patch).catch((e) => setError(String(e)));
  };

  const select = (sel: TimeSelection | null) => {
    setSelection(sel);
    setMoment(null);
    setCompareWindow([]);
    setTab(sel ? 'window' : 'full');
    if (sel) setPlayhead(sel.start);
  };

  const selectLabel = (l: LabelRecord) => {
    const later = s.labels.filter((x) => x.time > l.time).sort((a, b) => a.time - b.time)[0];
    select({ start: l.time, end: later ? later.time : Math.min(duration, l.time + 30), source: 'label' });
  };

  const toggle = (list: CompareSelection[], set: (l: CompareSelection[]) => void) => (p: string) =>
    set(list.some((c) => c.id === p) ? list.filter((c) => c.id !== p) : [...list, { kind: 'participant', id: p }]);

  const empty = !s.audio.length && !s.positions.length;

  return (
    <div className="app">
      <header>
        <h1>System X · Session Analytics</h1>
        {busy && <span className="busy">⏳ {busy}</span>}
        {error && (
          <span className="error" onClick={() => setError(null)} title="dismiss">
            ⚠ {error}
          </span>
        )}
      </header>
      <aside>
        <DataPanel s={s} busy={busy} run={run} />
        <AnnotationPanel
          s={s}
          color={color}
          armed={armed}
          setArmed={setArmed}
          playhead={playhead}
          save={saveAnnotations}
          onSelectLabel={selectLabel}
          onSelectEpisode={(e) => select({ start: e.start, end: e.end, source: 'episode' })}
        />
      </aside>
      <main>
        {empty ? (
          <div className="empty">
            <h2>No session loaded</h2>
            <p>Upload per-participant audio, a position log and a floor plan on the left, or load the sample session.</p>
            <button className="primary" disabled={!!busy} onClick={() => run('Loading sample…', api.sample)}>
              Load sample session
            </button>
          </div>
        ) : (
          <>
            <section className="top">
              <Timeline
                s={s}
                participants={participants}
                color={color}
                duration={duration}
                playhead={playhead}
                setPlayhead={setPlayhead}
                selection={selection}
                onSelect={select}
                armed={armed}
                onAssign={(time) => {
                  if (!armed) return;
                  saveAnnotations({ labels: [...s.labels, { id: Math.random().toString(36).slice(2, 9), time, category: armed, note: '' }] });
                }}
                onSelectLabel={selectLabel}
              />
              <VideoView video={s.video} playhead={playhead} setPlayhead={setPlayhead} />
            </section>

            <section className="views">
              <div className="tabs">
                <button className={tab === 'full' ? 'on' : ''} onClick={() => setTab('full')}>
                  Whole session
                </button>
                <button className={tab === 'window' ? 'on' : ''} disabled={!selected} onClick={() => setTab('window')}>
                  Selected window {selected && `(${selected.detail.window.start.toFixed(0)}–${selected.detail.window.end.toFixed(0)} s)`}
                </button>
                {selection && (
                  <button className="link" onClick={() => select(null)}>
                    clear selection
                  </button>
                )}
                <span className="hint">Click a participant in any view to add them to the comparison.</span>
              </div>
              {tab === 'full' || !selected ? (
                <>
                  <ViewsGrid d={full} s={s} participants={participants} color={color} picked={compareFull.map((c) => c.id)} onPick={toggle(compareFull, setCompareFull)} />
                  <CompareGallery cards={cardsFull} color={color} onClear={() => setCompareFull([])} onRemove={toggle(compareFull, setCompareFull)} />
                </>
              ) : (
                <>
                  <ViewsGrid d={selected.filtered} s={s} participants={participants} color={color} picked={compareWindow.map((c) => c.id)} onPick={toggle(compareWindow, setCompareWindow)} />
                  <CompareGallery cards={cardsWindow} color={color} onClear={() => setCompareWindow([])} onRemove={toggle(compareWindow, setCompareWindow)} />
                </>
              )}
            </section>

            {selected && (
              <section className="drill">
                <DetailView
                  detail={selected.detail}
                  participants={participants}
                  color={color}
                  categories={s.categories}
                  moment={moment}
                  onMoment={(m) => {
                    setMoment(m);
                    setPlayhead(m.time);
                  }}
                />
                <MomentView m={momentModel} s={s} color={color} />
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
