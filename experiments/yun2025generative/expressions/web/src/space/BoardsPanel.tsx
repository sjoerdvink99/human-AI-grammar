import { useEffect, useState } from 'react';
import type { FollowUp, SpacePage, Whiteboard as Board } from '../../../shared/types';
import { api, useJob } from '../api';
import { Empty, Progress } from '../components';
import Whiteboard from './Whiteboard';

export default function BoardsPanel({ pages, selectedPageIds, toggle }: { pages: SpacePage[]; selectedPageIds: string[]; toggle: (id: string) => void }) {
  const [boards, setBoards] = useState<Board[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** focus_areas: human-specified (process 4) */
  const [focusAreas, setFocusAreas] = useState<string[]>(['']);
  const auto = useJob<Board>();
  const focused = useJob<Board>();

  useEffect(() => {
    api<Board[]>('/api/space/boards').then((b) => {
      setBoards(b);
      setActiveId(b[0]?.id ?? null);
    });
  }, []);
  const add = (b?: Board) => {
    if (!b) return;
    setBoards((bs) => [b, ...bs]);
    setActiveId(b.id);
  };
  const active = boards.find((b) => b.id === activeId) ?? null;
  const replace = (b: Board) => setBoards((bs) => bs.map((x) => (x.id === b.id ? b : x)));

  return (
    <div className="boards">
      <div className="board-controls">
        <section className="card">
          <h3>Automatic insights</h3>
          <p className="muted small">Finds the main topics across all pages and writes sticky notes for each.</p>
          <button className="primary" disabled={auto.running || pages.length < 1} onClick={async () => add(await auto.run('/api/space/insights', {}))}>
            Generate insights board
          </button>
          <Progress {...auto} />
        </section>
        <section className="card">
          <h3>Focused board</h3>
          <p className="muted small">1. Select pages (checkboxes here or in the sidebar).</p>
          <ul className="mini-pages">
            {pages.map((p) => (
              <li key={p.id}>
                <label>
                  <input type="checkbox" checked={selectedPageIds.includes(p.id)} onChange={() => toggle(p.id)} /> {p.title}
                </label>
              </li>
            ))}
          </ul>
          <p className="muted small">2. Specify focus areas.</p>
          {focusAreas.map((f, i) => (
            <div key={i} className="row">
              <input
                placeholder={i === 0 ? 'e.g. release risks' : 'another focus area'}
                value={f}
                onChange={(e) => setFocusAreas((fa) => fa.map((x, j) => (j === i ? e.target.value : x)))}
                onKeyDown={(e) => e.key === 'Enter' && setFocusAreas((fa) => [...fa, ''])}
              />
              {focusAreas.length > 1 && (
                <button className="small" aria-label="Remove focus area" onClick={() => setFocusAreas((fa) => fa.filter((_, j) => j !== i))}>×</button>
              )}
            </div>
          ))}
          <div className="row">
            <button className="small" onClick={() => setFocusAreas((fa) => [...fa, ''])}>+ Focus area</button>
          </div>
          <button
            className="primary"
            disabled={focused.running || !selectedPageIds.length || !focusAreas.some((f) => f.trim())}
            onClick={async () => add(await focused.run('/api/space/focused', { selectedPageIds, focusAreas: focusAreas.filter((f) => f.trim()) }))}
          >
            Generate focused board
          </button>
          <Progress {...focused} />
        </section>
        <section className="card">
          <h3>Boards</h3>
          {!boards.length && <p className="muted small">None yet.</p>}
          <ul className="board-list">
            {boards.map((b) => (
              <li key={b.id} className={b.id === activeId ? 'active' : ''}>
                <button className="page-link" onClick={() => setActiveId(b.id)}>
                  <span className={`badge ${b.kind}`}>{b.kind === 'auto' ? 'auto' : 'focused'}</span> {b.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="board-main">
        {active ? (
          <>
            <div className="row between">
              <h2>{active.title}</h2>
              <button
                className="danger small"
                onClick={async () => {
                  if (!confirm('Delete this board?')) return;
                  await api(`/api/space/boards/${active.id}`, { method: 'DELETE' });
                  setBoards((bs) => bs.filter((b) => b.id !== active.id));
                  setActiveId(null);
                }}
              >
                Delete board
              </button>
            </div>
            <Whiteboard board={active} pages={pages} onChange={replace} />
            <FollowUps board={active} onChange={replace} />
          </>
        ) : (
          <Empty>Generate a board to see insights as sticky notes.</Empty>
        )}
      </div>
    </div>
  );
}

/** Process 5: follow-up questions on a whiteboard */
function FollowUps({ board, onChange }: { board: Board; onChange: (b: Board) => void }) {
  const [q, setQ] = useState('');
  const job = useJob<FollowUp>();
  const ask = async () => {
    const r = await job.run(`/api/space/boards/${board.id}/followups`, { question: q });
    if (r) {
      onChange({ ...board, followUps: [...board.followUps, r] });
      setQ('');
    }
  };
  return (
    <section className="followups">
      <h3>Ask about this board</h3>
      {board.followUps.map((f) => (
        <div key={f.id} className="qa">
          <div className="qa-q">{f.question}</div>
          <div className="qa-a">{f.answer}</div>
        </div>
      ))}
      <form className="ask" onSubmit={(e) => { e.preventDefault(); if (q.trim()) ask(); }}>
        <input placeholder="Follow-up question about these insights…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" disabled={job.running || !q.trim()}>Ask</button>
      </form>
      <Progress {...job} />
    </section>
  );
}
