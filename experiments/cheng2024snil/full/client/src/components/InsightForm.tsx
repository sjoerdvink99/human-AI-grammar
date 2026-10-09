// Process 2 — [human specify] -> (insight: instruction language)
import { useState } from 'react';
import type { GameData } from '../../../shared/types.ts';

export default function InsightForm({ game, onSubmit, busy }: { game: GameData; onSubmit: (insight: string) => void; busy: boolean }) {
  const [insight, setInsight] = useState('');
  const m = game.metadata;
  const players = game.box_scores.filter((b) => b.kind === 'player').sort((a, b) => b.PTS - a.PTS);
  const homeWon = m.finalHome > m.finalAway;
  const winner = homeWon ? m.home : m.away;
  const loserTop = players.find((p) => p.team !== winner.tricode)!;
  const winTop = players.find((p) => p.team === winner.tricode)!;
  const examples = [
    `${winTop.name} carried the ${winner.name} with ${winTop.PTS} points.`,
    `The ${winner.name} pulled away with a big run after halftime.`,
    `${loserTop.name} outscored ${winTop.name.split(' ')[1]} but it was not enough.`,
    `The final five minutes decided the game.`,
  ];
  return (
    <section className="panel">
      <h3>2 · Insight</h3>
      <form onSubmit={(e) => { e.preventDefault(); if (insight.trim()) onSubmit(insight.trim()); }}>
        <textarea rows={3} maxLength={600} placeholder="What is the story of this game? e.g. who made the difference, which run mattered…" value={insight} onChange={(e) => setInsight(e.target.value)} disabled={busy} />
        <div className="chips">
          {examples.map((x) => <button type="button" key={x} className="chip" onClick={() => setInsight(x)} disabled={busy}>{x}</button>)}
        </div>
        <button className="primary" type="submit" disabled={busy || !insight.trim()}>{busy ? 'Generating…' : 'Generate news'}</button>
      </form>
    </section>
  );
}
