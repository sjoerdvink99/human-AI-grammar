// Process 1 — (game_id: selection categorical) -> [tool_1 execute] -> box_scores + events + metadata + video_clips
import { useState } from 'react';
import type { GameData, GameListing } from '../../../shared/types.ts';

interface Props { games: GameListing[]; gameId: string; onChange: (id: string) => void; game: GameData | null; loading: boolean; error: string; disabled: boolean }

export default function GamePicker({ games, gameId, onChange, game, loading, error, disabled }: Props) {
  const [customId, setCustomId] = useState('');
  const [showBox, setShowBox] = useState(false);
  const m = game?.metadata;
  return (
    <section className="panel">
      <h3>1 · Game</h3>
      <div className="game-list">
        {games.map((g) => (
          <button key={g.gameId} disabled={disabled} className={`game-btn ${g.gameId === gameId ? 'active' : ''}`} onClick={() => onChange(g.gameId)}>
            <span>{g.label}</span>
            <span className="muted small">{g.date} · {g.source === 'simulated' ? 'simulated data' : 'NBA.com'}</span>
          </button>
        ))}
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (customId.trim()) onChange(customId.trim()); }}>
        <input placeholder="NBA.com game id, e.g. 0042300405" value={customId} onChange={(e) => setCustomId(e.target.value)} disabled={disabled} />
        <button type="submit" disabled={disabled}>Load</button>
      </form>
      {loading && <p className="muted small">Retrieving box score, play-by-play and highlights…</p>}
      {error && <p className="error small">{error}</p>}
      {m && (
        <div className="meta">
          <div className="scoreline">
            <span style={{ color: m.away.color }}>{m.away.tricode}</span> {m.finalAway} – {m.finalHome} <span style={{ color: m.home.color }}>{m.home.tricode}</span>
          </div>
          <div className="muted small">{m.date} · {m.arena} · {m.source === 'simulated' ? 'simulated game (fictional teams)' : 'NBA.com'}</div>
          <table className="quarters">
            <thead><tr><th /> {m.periods.map((p) => <th key={p.period}>{p.period <= 4 ? `Q${p.period}` : `OT${p.period - 4}`}</th>)}<th>T</th></tr></thead>
            <tbody>
              <tr><td>{m.away.tricode}</td>{m.periods.map((p) => <td key={p.period}>{p.away}</td>)}<td><b>{m.finalAway}</b></td></tr>
              <tr><td>{m.home.tricode}</td>{m.periods.map((p) => <td key={p.period}>{p.home}</td>)}<td><b>{m.finalHome}</b></td></tr>
            </tbody>
          </table>
          <div className="muted small">{game!.events.length} play-by-play events · {game!.video_clips.length} highlight clips</div>
          <button className="link small" onClick={() => setShowBox(!showBox)}>{showBox ? 'Hide' : 'Show'} box score</button>
          {showBox && (
            <table className="box">
              <thead><tr><th>Player</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th><th>+/-</th></tr></thead>
              <tbody>
                {game!.box_scores.filter((b) => b.kind === 'player').map((b) => (
                  <tr key={b.id}><td>{b.name} <span className="muted">{b.team}</span></td><td>{b.MIN}</td><td>{b.PTS}</td><td>{b.REB}</td><td>{b.AST}</td><td>{b.FG3M}</td><td>{b.PLUS_MINUS}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
