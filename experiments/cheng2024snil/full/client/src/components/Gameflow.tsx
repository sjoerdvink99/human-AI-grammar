// Process 3 — Inspect game evidence.
//   (news)+(events) -> [tool_5 translate] -> (gameflow) -> [human select] -> (event_selection) -> [tool_5 extract] -> (event_detail)
import { useMemo, useRef, useState } from 'react';
import type { GameEvent, GameMetadata, News } from '../../../shared/types.ts';
import { buildGameflow, eventDetail } from '../../../shared/gameflow.ts';

const W = 1000, H = 190, PAD = { l: 34, r: 10, t: 22, b: 22 };

interface Props { events: GameEvent[]; meta: GameMetadata; news: News; highlightEpisode: string | null; onPickEpisode: (id: string) => void }

export default function Gameflow({ events, meta, news, highlightEpisode, onPickEpisode }: Props) {
  const gameflow = useMemo(() => buildGameflow(events, news), [events, news]);
  const [event_selection, setEventSelection] = useState<number | null>(null);
  const [onlyScoring, setOnlyScoring] = useState(true);
  const svgRef = useRef<SVGSVGElement>(null);
  const x = (t: number) => PAD.l + ((W - PAD.l - PAD.r) * t) / gameflow.duration;
  const y = (m: number) => PAD.t + ((H - PAD.t - PAD.b) * (gameflow.maxAbs - m)) / (2 * gameflow.maxAbs);
  const scorePts = gameflow.points.filter((p) => p.scoring);
  const path = scorePts.reduce((acc, p, i) => {
    const prev = i ? scorePts[i - 1].margin : 0;
    return acc + ` L ${x(p.elapsed)} ${y(prev)} L ${x(p.elapsed)} ${y(p.margin)}`;
  }, `M ${x(0)} ${y(0)}`) + ` L ${x(gameflow.duration)} ${y(scorePts[scorePts.length - 1]?.margin ?? 0)}`;
  const area = `${path} L ${x(gameflow.duration)} ${y(0)} L ${x(0)} ${y(0)} Z`;
  const markers = gameflow.points.filter((p) => (onlyScoring ? p.scoring : p.type !== 'period_start' && p.type !== 'period_end'));

  const onMove = (ev: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current!;
    const rect = svg.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * W;
    const t = ((px - PAD.l) / (W - PAD.l - PAD.r)) * gameflow.duration;
    let best = markers[0], bd = Infinity;
    for (const p of markers) { const d = Math.abs(p.elapsed - t); if (d < bd) { bd = d; best = p; } }
    if (best && bd < gameflow.duration / 60) setEventSelection(best.eventId);
    else setEventSelection(null);
  };

  const event_detail = event_selection != null ? eventDetail(events, event_selection, meta) : null;
  const sel = event_detail ? gameflow.points.find((p) => p.eventId === event_selection) : null;

  return (
    <section className="panel gameflow">
      <div className="panel-head">
        <h3>Gameflow <span className="muted small">score margin over time — hover for play-by-play, click a band to open its episode</span></h3>
        <label className="small"><input type="checkbox" checked={onlyScoring} onChange={(e) => setOnlyScoring(e.target.checked)} /> scoring plays only</label>
      </div>
      <div className="gf-wrap">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" onMouseMove={onMove} onMouseLeave={() => setEventSelection(null)}>
          <defs>
            <clipPath id="above"><rect x="0" y="0" width={W} height={y(0)} /></clipPath>
            <clipPath id="below"><rect x="0" y={y(0)} width={W} height={H} /></clipPath>
          </defs>
          {gameflow.episodeBands.map((b) => (
            <g key={b.episodeId} className="band" onClick={() => onPickEpisode(b.episodeId)}>
              <rect x={x(b.start)} y={PAD.t - 14} width={Math.max(2, x(b.end) - x(b.start))} height={H - PAD.b - PAD.t + 14} fill={b.episodeId === highlightEpisode ? 'rgba(250,204,21,0.28)' : 'rgba(148,163,184,0.12)'} stroke={b.episodeId === highlightEpisode ? '#ca8a04' : 'none'} />
              <text x={x(b.start) + 4} y={PAD.t - 4} fontSize="11" fill="#475569">{b.index + 1}</text>
            </g>
          ))}
          {gameflow.periodLines.map((t) => <line key={t} x1={x(t)} x2={x(t)} y1={PAD.t} y2={H - PAD.b} stroke="#cbd5e1" strokeDasharray="3 3" />)}
          {[1, 2, 3, 4].map((q) => <text key={q} x={x((q - 0.5) * 720)} y={H - 6} fontSize="11" textAnchor="middle" fill="#64748b">Q{q}</text>)}
          <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="#94a3b8" />
          <path d={area} fill={meta.home.color} opacity="0.35" clipPath="url(#above)" />
          <path d={area} fill={meta.away.color} opacity="0.35" clipPath="url(#below)" />
          <path d={path} fill="none" stroke="#334155" strokeWidth="1.4" />
          <text x={4} y={PAD.t + 24} fontSize="11" fill={meta.home.color} fontWeight="600">{meta.home.tricode}</text>
          <text x={4} y={H - PAD.b - 2} fontSize="11" fill={meta.away.color} fontWeight="600">{meta.away.tricode}</text>
          <text x={PAD.l - 4} y={y(gameflow.maxAbs) + 4} fontSize="9" textAnchor="end" fill="#94a3b8">+{gameflow.maxAbs}</text>
          {markers.map((p) => (
            <circle key={p.eventId} cx={x(p.elapsed)} cy={y(p.margin)} r={p.eventId === event_selection ? 5 : 2} fill={p.team === meta.home.tricode ? meta.home.color : p.team === meta.away.tricode ? meta.away.color : '#64748b'} opacity={p.eventId === event_selection ? 1 : 0.7} />
          ))}
          {sel && <line x1={x(sel.elapsed)} x2={x(sel.elapsed)} y1={PAD.t} y2={H - PAD.b} stroke="#0f172a" strokeWidth="0.8" />}
        </svg>
        {event_detail && sel && (
          <div className="gf-tip" style={{ left: `${Math.min(78, Math.max(0, (x(sel.elapsed) / W) * 100 - 10))}%` }}>
            <div className="small muted">Q{event_detail.event.period} {event_detail.event.clock} · {event_detail.event.type.replace(/_/g, ' ')}</div>
            <div><b>{event_detail.event.description}</b></div>
            <div className="small">{event_detail.scoreline} · {event_detail.marginText}</div>
            {event_detail.previous.length > 0 && <div className="small muted">before: {event_detail.previous.map((e) => e.description).join(' · ')}</div>}
          </div>
        )}
      </div>
    </section>
  );
}
