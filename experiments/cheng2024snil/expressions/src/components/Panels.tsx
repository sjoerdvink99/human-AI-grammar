import { useState } from 'react';
import type { GameData, GameSummary, TraceStep } from '../../shared/types.ts';

/** Process 1: game_id_1 (selection categorical) -> tool_1 execute -> game data */
export function GamePicker({ games, gameId, game, onPick }: { games: GameSummary[]; gameId: string | null; game: GameData | null; onPick: (id: string) => void }) {
  const [showBox, setShowBox] = useState(false);
  return (
    <section className="card">
      <h3>1 · Game</h3>
      <div className="game-buttons">
        {games.map((g) => (
          <button key={g.id} className={g.id === gameId ? 'active' : ''} onClick={() => onPick(g.id)}>
            {g.label}<span className="muted small"> {g.date}</span>
          </button>
        ))}
      </div>
      {game && (
        <>
          <div className="scoreline">
            <span style={{ color: game.metadata.home.color }}>{game.metadata.home.name}</span> <b>{game.metadata.finalScore.home}</b>
            {' – '}
            <b>{game.metadata.finalScore.away}</b> <span style={{ color: game.metadata.away.color }}>{game.metadata.away.name}</span>
          </div>
          <div className="muted small">{game.metadata.venue} · {game.events.length} events · {game.video_clips.length} clips · quarters {game.metadata.periodScores.home.join('/')} vs {game.metadata.periodScores.away.join('/')}</div>
          <button className="link" onClick={() => setShowBox(!showBox)}>{showBox ? 'Hide' : 'Show'} box score</button>
          {showBox && (
            <table className="box">
              <thead><tr><th>Player</th><th>Tm</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th><th>FG</th></tr></thead>
              <tbody>{game.box_scores.map((b) => (
                <tr key={b.player}><td>{b.player}</td><td>{b.team}</td><td>{b.PTS}</td><td>{b.REB}</td><td>{b.AST}</td><td>{b.TPM}</td><td>{b.FGM}/{b.FGA}</td></tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}

/** Process 2, human specify: insight_1 (instruction language) */
export function InsightForm({ game, busy, onSubmit }: { game: GameData | null; busy: boolean; onSubmit: (insight: string) => void }) {
  const [text, setText] = useState('');
  const examples = game ? suggestions(game) : [];
  return (
    <section className="card">
      <h3>2 · Insight</h3>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What should the story show? e.g. who dominated, when the game turned…" disabled={!game || busy} />
      <div className="chips">{examples.map((s) => <button key={s} className="chip" onClick={() => setText(s)} disabled={busy}>{s}</button>)}</div>
      <button className="primary" disabled={!game || busy || !text.trim()} onClick={() => onSubmit(text)}>{busy ? 'Generating…' : 'Generate news'}</button>
    </section>
  );
}

function suggestions(game: GameData): string[] {
  const top = [...game.box_scores].sort((a, b) => b.PTS - a.PTS);
  const reb = [...game.box_scores].sort((a, b) => b.REB - a.REB)[0];
  const three = [...game.box_scores].sort((a, b) => b.TPM - a.TPM)[0];
  return [
    `${top[0].player} carried the scoring load with ${top[0].PTS} points`,
    `${three.player} heated up from three-point range`,
    `${top[0].player} and ${top[1].player} traded buckets all game`,
    `${reb.player} controlled the boards`,
  ];
}

/** Trace of every transformation that ran, named as in the design. */
export function PipelineTrace({ trace, running, expected }: { trace: TraceStep[]; running: boolean; expected: string[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const pending = expected.slice(trace.length);
  return (
    <section className="card trace">
      <h3>Pipeline</h3>
      <ol>
        {trace.map((t, i) => (
          <li key={i} className={`done actor-${t.actor}`}>
            <button className="link" onClick={() => setOpen(open === i ? null : i)}>
              <code>[{t.step}]</code> → <code>{t.output}</code> <span className="muted small">{t.ms ? `${(t.ms / 1000).toFixed(1)}s` : ''}</span>
            </button>
            {open === i && <pre>{JSON.stringify(t.data, null, 2).slice(0, 6000)}</pre>}
          </li>
        ))}
        {running && pending.map((p, i) => <li key={p + i} className={i === 0 ? 'running' : 'pending'}><code>[{p}]</code>{i === 0 && <span className="spinner" />}</li>)}
      </ol>
    </section>
  );
}
