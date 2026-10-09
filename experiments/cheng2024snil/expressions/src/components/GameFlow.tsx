// Process 3: gameflow_1 (score-margin chart) — human select on the chart -> event_selection_1 -> event_detail_1
import { useEffect, useState } from 'react';
import type { EventDetail, GameData, GameFlowPoint, News } from '../../shared/types.ts';
import { STAT_LABEL } from '../../shared/types.ts';
import { VideoCanvas } from './VideoCanvas.tsx';

const W = 640;
const H = 170;
const M = { l: 36, r: 10, t: 14, b: 22 };

export function GameFlow({ points, game, news, selectedId, onSelect, detail, onJumpToEpisode }: {
  points: GameFlowPoint[]; game: GameData; news: News | null; selectedId: number | null;
  onSelect: (eventId: number) => void; detail: EventDetail | null; onJumpToEpisode: (index: number) => void;
}) {
  const { home, away } = game.metadata;
  const maxAbs = Math.max(5, ...points.map((p) => Math.abs(p.margin)));
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const x = (s: number) => M.l + (s / 2880) * iw;
  const y = (m: number) => M.t + ih / 2 - (m / maxAbs) * (ih / 2);
  const inNews = new Set(news?.episodes.flatMap((e) => e.clip.eventIds) ?? []);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.gameSec)},${y(p.margin)}`).join(' ');

  return (
    <div className="gameflow">
      <svg viewBox={`0 0 ${W} ${H}`} className="gameflow-svg">
        <rect x={M.l} y={M.t} width={iw} height={ih / 2} fill={home.color} opacity={0.07} />
        <rect x={M.l} y={M.t + ih / 2} width={iw} height={ih / 2} fill={away.color} opacity={0.07} />
        <text x={M.l + 4} y={M.t + 11} fontSize={10} fill={home.color}>{home.abbr} leads</text>
        <text x={M.l + 4} y={H - M.b - 4} fontSize={10} fill={away.color}>{away.abbr} leads</text>
        {[1, 2, 3].map((q) => <line key={q} x1={x(q * 720)} x2={x(q * 720)} y1={M.t} y2={H - M.b} stroke="#cbd5e1" strokeDasharray="3 3" />)}
        {[1, 2, 3, 4].map((q) => <text key={q} x={x(q * 720 - 360)} y={H - 6} fontSize={10} textAnchor="middle" fill="#64748b">Q{q}</text>)}
        <line x1={M.l} x2={W - M.r} y1={y(0)} y2={y(0)} stroke="#94a3b8" />
        <text x={M.l - 4} y={y(maxAbs) + 4} fontSize={9} textAnchor="end" fill="#64748b">+{maxAbs}</text>
        <text x={M.l - 4} y={y(-maxAbs)} fontSize={9} textAnchor="end" fill="#64748b">−{maxAbs}</text>
        <path d={path} fill="none" stroke="#334155" strokeWidth={1.5} />
        {points.map((p) => (
          <circle key={p.eventId} cx={x(p.gameSec)} cy={y(p.margin)} r={selectedId === p.eventId ? 6 : inNews.has(p.eventId) ? 4 : 2.6}
            fill={p.team === home.abbr ? home.color : away.color} stroke={inNews.has(p.eventId) ? '#f59e0b' : 'none'} strokeWidth={2}
            className="flow-dot" onClick={() => onSelect(p.eventId)}>
            <title>{p.label} ({p.home}-{p.away})</title>
          </circle>
        ))}
      </svg>
      <div className="legend-small">Click a scoring event. Orange rings = events used in the news.</div>
      {detail && <EventDetailCard detail={detail} game={game} onJumpToEpisode={onJumpToEpisode} news={news} />}
    </div>
  );
}

function EventDetailCard({ detail, game, news, onJumpToEpisode }: { detail: EventDetail; game: GameData; news: News | null; onJumpToEpisode: (i: number) => void }) {
  const [t, setT] = useState(detail.clip.videoStart);
  useEffect(() => {
    setT(detail.clip.videoStart);
    const id = setInterval(() => setT((v) => (v + 0.05 > detail.clip.videoEnd ? detail.clip.videoStart : v + 0.05)), 50);
    return () => clearInterval(id);
  }, [detail]);
  const e = detail.event;
  return (
    <div className="event-detail">
      <div className="mini-video"><VideoCanvas game={game} t={t} highlightIds={[e.id]} /></div>
      <div>
        <h4>Q{e.period} {e.clock} — {e.description}</h4>
        <p>Score {game.metadata.home.abbr} {e.homeScore} – {e.awayScore} {game.metadata.away.abbr} (margin {detail.margin > 0 ? '+' : ''}{detail.margin})</p>
        <p className="muted">{e.player} so far: {Object.entries(detail.playerToDate).filter(([, v]) => v).map(([k, v]) => `${v} ${STAT_LABEL[k as keyof typeof STAT_LABEL]}`).join(', ') || '—'}</p>
        {detail.inNews.length > 0 && news && (
          <p>Appears in episode {detail.inNews.map((i) => {
            const pos = news.episodes.findIndex((ep) => ep.index === i);
            return <button key={i} className="link" onClick={() => onJumpToEpisode(i)}>{pos + 1}. {news.episodes[pos].title}</button>;
          })}</p>
        )}
      </div>
    </div>
  );
}
