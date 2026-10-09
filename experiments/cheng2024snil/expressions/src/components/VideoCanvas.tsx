// Synthetic broadcast "video" (video_clips_1 / aligned_clips_1): renders the play-by-play at video time t on a canvas.
import { useEffect, useRef } from 'react';
import type { GameData, GameEvent } from '../../shared/types.ts';

const W = 640;
const H = 360;

export function VideoCanvas({ game, t, highlightIds = [] }: { game: GameData; t: number; highlightIds?: number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) draw(ctx, game, t, new Set(highlightIds));
  }, [game, t, highlightIds]);
  return <canvas ref={ref} width={W} height={H} className="video" />;
}

function draw(ctx: CanvasRenderingContext2D, game: GameData, t: number, hl: Set<number>) {
  const { metadata: m, events } = game;
  // Current event: last event whose video time has started.
  let idx = events.findIndex((e) => e.videoSec - 2 > t) - 1;
  if (idx < -1) idx = events.length - 1;
  const cur: GameEvent | undefined = events[Math.max(0, idx)];
  const local = cur ? t - (cur.videoSec - 2) : 0; // 0..4 seconds inside the event
  const teamColor = (abbr: string) => (abbr === m.home.abbr ? m.home.color : m.away.color);

  // court
  ctx.fillStyle = '#c98f55';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#b97c45';
  for (let i = 0; i < W; i += 40) ctx.fillRect(i, 0, 20, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  const cx = (x: number) => 40 + x * (W - 80);
  const cy = (y: number) => H - 30 - y * (H - 70);
  const hoop = { x: cx(0.5), y: cy(0.08) };
  ctx.strokeRect(cx(0), cy(1), cx(1) - cx(0), cy(0) - cy(1));
  ctx.strokeRect(cx(0.36), cy(0.42), cx(0.64) - cx(0.36), cy(0) - cy(0.42));
  ctx.beginPath();
  ctx.ellipse(hoop.x, hoop.y, (cx(0.5 + 0.52 * 0.95) - hoop.x), (hoop.y - cy(0.08 + 0.52)), 0, Math.PI, 2 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = '#ff6b00';
  ctx.beginPath();
  ctx.arc(hoop.x, hoop.y, 8, 0, Math.PI * 2);
  ctx.stroke();

  if (cur) {
    const color = teamColor(cur.team);
    const sx = cx(cur.x);
    const sy = cy(cur.y);
    // other players (deterministic positions per event)
    for (let k = 0; k < 8; k++) {
      const a = (cur.id * 37 + k * 71) % 360;
      const px = cx(0.5 + Math.cos((a * Math.PI) / 180) * (0.15 + (k % 4) * 0.1));
      const py = cy(0.25 + Math.abs(Math.sin((a * Math.PI) / 180)) * (0.15 + (k % 3) * 0.12));
      ctx.fillStyle = k % 2 ? m.home.color : m.away.color;
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // main actor
    ctx.fillStyle = color;
    ctx.strokeStyle = hl.has(cur.id) ? '#fde047' : '#fff';
    ctx.lineWidth = hl.has(cur.id) ? 4 : 2;
    ctx.beginPath(); ctx.arc(sx, sy, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(cur.player.split(' ').slice(-1)[0], sx, sy - 18);
    // ball flight for shots
    const shot = /made|missed/.test(cur.type) && !cur.type.startsWith('ft');
    if (shot || cur.type.startsWith('ft')) {
      const p = Math.min(1, Math.max(0, (local - 0.6) / 1.4));
      const bx = sx + (hoop.x - sx) * p;
      const by = sy + (hoop.y - sy) * p - Math.sin(p * Math.PI) * 70;
      ctx.fillStyle = '#f97316';
      ctx.beginPath(); ctx.arc(bx, by, 6, 0, Math.PI * 2); ctx.fill();
      if (p >= 1 && cur.points > 0) {
        ctx.fillStyle = 'rgba(253,224,71,0.95)';
        ctx.font = 'bold 28px system-ui';
        ctx.fillText(`+${cur.points}`, hoop.x, hoop.y + 50);
      }
    }
    // lower-third caption
    ctx.fillStyle = 'rgba(15,23,42,0.82)';
    ctx.fillRect(0, H - 26, W, 26);
    ctx.fillStyle = color;
    ctx.fillRect(0, H - 26, 6, 26);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '13px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(cur.description, 14, H - 8);
  }

  // scoreboard bug
  const home = cur?.homeScore ?? 0;
  const away = cur?.awayScore ?? 0;
  ctx.fillStyle = 'rgba(15,23,42,0.88)';
  ctx.fillRect(12, 10, 230, 30);
  ctx.font = 'bold 14px system-ui';
  ctx.textAlign = 'left';
  ctx.fillStyle = m.home.color; ctx.fillRect(12, 10, 5, 30);
  ctx.fillStyle = '#fff';
  ctx.fillText(`${m.home.abbr} ${home}`, 24, 30);
  ctx.fillText(`${m.away.abbr} ${away}`, 96, 30);
  ctx.fillStyle = m.away.color; ctx.fillRect(88, 14, 4, 22);
  ctx.fillStyle = '#fbbf24';
  ctx.fillText(cur ? `Q${cur.period} ${cur.clock}` : '', 165, 30);
}
