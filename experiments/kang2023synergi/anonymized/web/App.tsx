import { useEffect, useMemo, useState } from 'react';
import type { Board as B, BoardDoc, ConceptMap as CM, Document, Evidence, ExplorationTrace, Highlight } from '../shared/types';
import { api } from './api';
import { Board } from './Board';
import { ConceptMap } from './ConceptMap';
import { Reader } from './Reader';
import { Trace } from './Trace';

function useStored<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? (JSON.parse(s) as T) : init; } catch { return init; }
  });
  useEffect(() => { localStorage.setItem(key, JSON.stringify(v)); }, [key, v]);
  return [v, setV];
}

export const STAGES: Array<[string, string]> = [
  ['r4_terms', 'tool_6 extract · query terms'],
  ['r5_termGraph', 'tool_1 execute · term graph'],
  ['r6_nodeWeights', 'model_1 translate · term weights'],
  ['r7_docHits', 'tool_2 execute · documents'],
  ['r8_passages', 'tool_3 match · passages'],
  ['r9_concepts', 'tool_4 extract · concepts'],
  ['r10_conceptScores', 'model_2 translate · relevance'],
  ['r11_topConcepts', 'tool_5 select · top concepts'],
  ['r13_1_conceptGraph', 'tool_5 compose · concept graph'],
  ['r14_labels', 'model_3 generate · theme labels'],
  ['r13_2_conceptMap', 'tool_5 compose · labeled map'],
];

interface Round { id: string; at: number; trace: ExplorationTrace }

export function App() {
  const [library, setLibrary] = useState<Array<{ id: string; title: string }>>([]);
  const [docId, setDocId] = useStored<string>('sx.docId', 'doc01');
  const [doc, setDoc] = useState<Document | null>(null);                       // r1
  const [highlights, setHighlights] = useStored<Highlight[]>('sx.r2', []);       // r2
  const [focusIds, setFocusIds] = useState<Set<string>>(new Set());             // r3
  const [rounds, setRounds] = useStored<Round[]>('sx.rounds', []);
  const [activeRound, setActiveRound] = useState<number>(-1);
  const [running, setRunning] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);                  // r15
  const [evidence, setEvidence] = useState<Evidence[]>([]);                     // r16
  const [picked, setPicked] = useState<Set<string>>(new Set());                 // r18
  const [boardHist, setBoardHist] = useStored<B[]>('sx.r17', [{ nodes: [], edges: [] }]); // r17 versions
  const [boardDocs, setBoardDocs] = useState<BoardDoc[]>([]);                   // r19
  const [relabeling, setRelabeling] = useState(false);
  const [adding, setAdding] = useState(false);

  const board = boardHist[boardHist.length - 1];
  const round = rounds[activeRound >= 0 ? activeRound : rounds.length - 1];
  const map: CM | undefined = round?.trace.r13_2_conceptMap;

  useEffect(() => { api.listDocuments().then(setLibrary).catch((e) => setError(String(e))); }, []);
  // process 6: [tool_6 execute] r20 → r1_2
  useEffect(() => { if (docId) api.openDocument(docId).then(setDoc).catch((e) => setError(String(e))); }, [docId]);

  // processes 4/5: [tool_6 extract] r17 → r19, re-run on every structural change of the board (the loop)
  const boardKey = JSON.stringify({ n: board.nodes.map((n) => [n.id, n.label]), e: board.edges.map((e) => [e.source, e.target]) });
  useEffect(() => {
    if (board.nodes.length === 0) { setBoardDocs([]); return; }
    api.boardDocs(board).then(setBoardDocs).catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardKey]);

  // process 3: [tool_6 select] r15 → r16
  useEffect(() => {
    if (!focused || !map) { setEvidence([]); return; }
    const n = map.nodes.find((x) => x.id === focused);
    if (n) api.evidence(n.label).then(setEvidence).catch((e) => setError(String(e)));
  }, [focused, map]);

  const focus = highlights.filter((h) => focusIds.has(h.id));

  async function runExplore() {
    setError(null); setRunning([]); setFocused(null); setPicked(new Set());
    try {
      const trace = await api.explore(focus, (stage) => setRunning((r) => [...(r ?? []), stage]));
      setRounds((rs) => [...rs, { id: `x${Date.now()}`, at: Date.now(), trace }]);
      setActiveRound(-1);
    } catch (e) { setError((e as Error).message); }
    setRunning(null);
  }

  async function regenerateLabels() {
    if (!round) return;
    setRelabeling(true); setError(null);
    try {
      const { r14_labels, r13_2_conceptMap } = await api.regenerateLabels(round.trace.r13_1_conceptGraph);
      const idx = rounds.indexOf(round);
      setRounds((rs) => rs.map((r, i) => (i === idx ? { ...r, trace: { ...r.trace, r14_labels, r13_2_conceptMap } } : r)));
    } catch (e) { setError((e as Error).message); }
    setRelabeling(false);
  }

  // process 4: [human compose] r13_2 + r17_1 + r18 → r17_2
  function addToBoard() {
    if (!map || picked.size === 0) return;
    const existing = new Set(board.nodes.map((n) => n.id));
    const added = map.nodes.filter((n) => picked.has(n.id) && !existing.has(n.id))
      .map((n, i) => {
        const k = board.nodes.length + i;
        return { id: n.id, label: n.label, cluster: n.cluster, x: 100 + (k % 3) * 180, y: 45 + (Math.floor(k / 3) * 55) % 330 };
      });
    const ids = new Set([...existing, ...added.map((n) => n.id)]);
    const edges = [...board.edges];
    for (const e of map.edges) {
      if (!ids.has(e.source) || !ids.has(e.target)) continue;
      if (!picked.has(e.source) && !picked.has(e.target)) continue;
      if (edges.some((x) => (x.source === e.source && x.target === e.target) || (x.source === e.target && x.target === e.source))) continue;
      edges.push({ source: e.source, target: e.target, weight: e.weight });
    }
    commitBoard({ nodes: [...board.nodes, ...added], edges });
    setPicked(new Set());
  }

  function commitBoard(b: B) { setBoardHist((h) => [...h, b].slice(-50)); }
  function moveNode(id: string, x: number, y: number) {
    setBoardHist((h) => { const last = h[h.length - 1]; return [...h.slice(0, -1), { ...last, nodes: last.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) }]; });
  }

  async function addDocument() {
    const title = prompt('Document title');
    if (!title) return;
    const text = prompt('Paste the document text');
    if (!text) return;
    setAdding(true);
    try { const d = await api.addDocument(title, text); setLibrary(await api.listDocuments()); setDocId(d.id); }
    catch (e) { setError((e as Error).message); }
    setAdding(false);
  }

  const onBoardIds = useMemo(() => new Set(board.nodes.map((n) => n.id)), [board]);
  const focusedNode = map?.nodes.find((n) => n.id === focused);

  return (
    <div className="app">
      <header>
        <h1>System X <span>read · highlight · map · collect</span></h1>
        {error && <div className="error" onClick={() => setError(null)}>{error} ✕</div>}
      </header>
      <main>
        <section className="col reader-col">
          <div className="lib">
            <select value={docId} onChange={(e) => setDocId(e.target.value)}>
              {library.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </select>
            <button onClick={addDocument} disabled={adding}>+ Document</button>
          </div>
          <Reader doc={doc} highlights={highlights} onAddHighlight={(h) => { setHighlights((hs) => [...hs, h]); setFocusIds((s) => new Set([...s, h.id])); }} />
          <div className="highlights">
            <h3>Highlights <small>check the ones to explore</small></h3>
            {highlights.length === 0 && <p className="hint">No highlights yet.</p>}
            {highlights.map((h) => (
              <label key={h.id} className={`hl ${focusIds.has(h.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={focusIds.has(h.id)} onChange={() => setFocusIds((s) => { const n = new Set(s); if (n.has(h.id)) n.delete(h.id); else n.add(h.id); return n; })} />
                <span className="hl-text">“{h.text}”<em>{h.docTitle}</em></span>
                <button className="x" title="Remove" onClick={(e) => { e.preventDefault(); setHighlights((hs) => hs.filter((x) => x.id !== h.id)); setFocusIds((s) => { const n = new Set(s); n.delete(h.id); return n; }); }}>✕</button>
              </label>
            ))}
            <button className="primary" disabled={focus.length === 0 || running !== null} onClick={runExplore}>
              {running ? 'Exploring…' : `Explore ${focus.length || ''} highlight${focus.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </section>

        <section className="col map-col">
          <div className="rounds">
            {rounds.map((r, i) => (
              <button key={r.id} className={round === r ? 'active' : ''} onClick={() => { setActiveRound(i); setFocused(null); setPicked(new Set()); }}
                title={r.trace.r3_focus.map((f) => f.text).join(' / ')}>
                #{i + 1} {r.trace.r13_2_conceptMap.clusters.map((c) => c.label).filter(Boolean).slice(0, 1).join('')}
              </button>
            ))}
            {rounds.length > 0 && <button className="link" onClick={() => { if (confirm('Clear all exploration rounds?')) { setRounds([]); setActiveRound(-1); } }}>clear</button>}
          </div>
          {running && (
            <ol className="progress">
              {STAGES.map(([k, label]) => {
                const done = running.includes(k);
                const next = !done && STAGES.findIndex(([s]) => !running.includes(s)) === STAGES.findIndex(([s]) => s === k);
                return <li key={k} className={done ? 'done' : next ? 'now' : ''}>{label}</li>;
              })}
            </ol>
          )}
          {!running && map && (
            <>
              <div className="toolbar">
                <span className="hint">Click a concept for evidence · shift-click to pick for the board</span>
                <button className="primary" disabled={picked.size === 0} onClick={addToBoard}>Add {picked.size || ''} to board</button>
                <button onClick={regenerateLabels} disabled={relabeling}>{relabeling ? 'Labeling…' : 'Regenerate labels'}</button>
              </div>
              <ConceptMap map={map} focused={focused} picked={picked} onBoardIds={onBoardIds}
                onFocus={(id) => setFocused(id === focused ? null : id)}
                onTogglePick={(id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })} />
              {focusedNode && (
                <div className="evidence">
                  <h3>Evidence for “{focusedNode.label}” <small>{evidence.length} passages</small></h3>
                  {evidence.map((e, i) => (
                    <blockquote key={i}>{e.snippet}<cite>{e.title}</cite></blockquote>
                  ))}
                </div>
              )}
              <Trace trace={round.trace} />
            </>
          )}
          {!running && !map && <div className="empty">Highlight passages, check them, and press Explore to build a concept map.</div>}
        </section>

        <section className="col board-col">
          <h3>Board</h3>
          <Board board={board} version={boardHist.length} canUndo={boardHist.length > 1}
            onChange={commitBoard} onMove={moveNode} onUndo={() => setBoardHist((h) => (h.length > 1 ? h.slice(0, -1) : h))} />
          <div className="board-docs">
            <h3>Documents for this board</h3>
            {board.nodes.length === 0 && <p className="hint">Add concepts to the board to get document suggestions.</p>}
            {boardDocs.map((d) => (
              <button key={d.docId} className={`doc-rec ${d.docId === docId ? 'current' : ''}`} onClick={() => setDocId(d.docId)}>
                <strong>{d.title}</strong>
                <span className="bar"><span style={{ width: `${Math.min(100, (d.score / (boardDocs[0]?.score || 1)) * 100)}%` }} /></span>
                <small>{d.matched.join(' · ')}</small>
              </button>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
