// Plays r28 (animated chart): the chart SVG with timeline-driven overlay animations and narration audio.
import { useEffect, useRef, useState } from "react";
import type { AnimatedChart, Bounds } from "../../shared/types";

const PAD = 8;
const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

export function overlayFor(anim: AnimatedChart["timeline"][number] | undefined, local: number, w: number, h: number) {
  if (!anim || !anim.bounds) return { overlay: "", viewBox: `0 0 ${w} ${h}` };
  const b: Bounds = { x1: anim.bounds.x1 - PAD, y1: anim.bounds.y1 - PAD, x2: anim.bounds.x2 + PAD, y2: anim.bounds.y2 + PAD };
  const p = ease(local / 0.8);
  const bw = b.x2 - b.x1, bh = b.y2 - b.y1;
  let overlay = "";
  let viewBox = `0 0 ${w} ${h}`;
  switch (anim.animation) {
    case "highlight":
      overlay = `<rect x="${b.x1}" y="${b.y1}" width="${bw}" height="${bh}" rx="6" fill="none" stroke="#f59e0b" stroke-width="${2 + 2 * Math.sin(local * 6) ** 2}" opacity="${p}"/>`;
      break;
    case "dim":
      overlay = `<path fill-rule="evenodd" fill="white" opacity="${0.75 * p}" d="M0 0H${w}V${h}H0Z M${b.x1} ${b.y1}H${b.x2}V${b.y2}H${b.x1}Z"/>`;
      break;
    case "annotate": {
      const cx = Math.min(w - 170, Math.max(10, b.x2 + 10)), cy = Math.max(24, b.y1 - 10);
      overlay = `<g opacity="${p}"><rect x="${b.x1}" y="${b.y1}" width="${bw}" height="${bh}" fill="none" stroke="#e11d48" stroke-width="2" stroke-dasharray="4 3"/>
        <rect x="${cx}" y="${cy - 18}" width="160" height="26" rx="5" fill="#111827"/>
        <text x="${cx + 8}" y="${cy}" font-family="sans-serif" font-size="12" fill="white">${escapeXml((anim.note || anim.text).slice(0, 26))}</text></g>`;
      break;
    }
    case "reveal": {
      const x = b.x2 * p; // wipe the chart in from the left up to the target's right edge
      overlay = `<rect x="${x}" y="0" width="${Math.max(0, w - x)}" height="${h}" fill="white" opacity="0.92"/>`;
      break;
    }
    case "zoom": {
      const z = p;
      const vw = w - (w - Math.max(bw * 1.6, w * 0.35)) * z;
      const vh = vw * (h / w);
      const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
      const x = Math.min(Math.max(0, cx - vw / 2), w - vw) * z;
      const y = Math.min(Math.max(0, cy - vh / 2), h - vh) * z;
      viewBox = `${x} ${y} ${vw} ${vh}`;
      overlay = `<rect x="${b.x1}" y="${b.y1}" width="${bw}" height="${bh}" fill="none" stroke="#f59e0b" stroke-width="2" opacity="${p}"/>`;
      break;
    }
  }
  return { overlay, viewBox };
}

export const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function ChartPlayer({ chart }: { chart: AnimatedChart }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const raf = useRef<number | undefined>(undefined);
  const start = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const lastIdx = useRef(-1);

  const current = chart.timeline.find((s) => t >= s.start && t < s.start + s.duration) ?? (t >= chart.total ? chart.timeline[chart.timeline.length - 1] : undefined);

  useEffect(() => {
    if (!playing) return;
    start.current = performance.now() - t * 1000;
    const tick = () => {
      const now = (performance.now() - start.current) / 1000;
      if (now >= chart.total) { setT(chart.total); setPlaying(false); return; }
      setT(now);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  useEffect(() => {
    if (!playing || !current) return;
    if (current.index !== lastIdx.current) {
      lastIdx.current = current.index;
      audio.current?.pause();
      if (current.audioUrl) {
        audio.current = new Audio(current.audioUrl);
        audio.current.currentTime = Math.max(0, t - current.start);
        audio.current.play().catch(() => undefined);
      }
    }
  }, [current, playing, t]);

  useEffect(() => { if (!playing) { audio.current?.pause(); lastIdx.current = -1; } }, [playing]);
  useEffect(() => () => audio.current?.pause(), []);

  const { overlay, viewBox } = overlayFor(current, current ? t - current.start : 0, chart.width, chart.height);
  const inner = chart.svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

  return (
    <div className="player">
      <svg viewBox={viewBox} width="100%" style={{ maxHeight: 460, transition: "none", background: "white" }}
        dangerouslySetInnerHTML={{ __html: `${inner}<g class="overlay">${overlay}</g>` }} />
      <div className="subtitle">{current?.text ?? "▶ press play"}</div>
      <div className="controls">
        <button onClick={() => { if (t >= chart.total) setT(0); setPlaying(!playing); }}>{playing ? "❚❚ Pause" : "▶ Play"}</button>
        <input type="range" min={0} max={chart.total} step={0.05} value={t} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} />
        <span className="muted">{t.toFixed(1)} / {chart.total.toFixed(1)} s</span>
      </div>
      <div className="timeline">
        {chart.timeline.map((s) => (
          <button key={s.index} className={current?.index === s.index ? "on" : ""} style={{ flex: s.duration }} onClick={() => { setPlaying(false); setT(s.start + 0.01); }} title={s.text}>
            {s.animation}
          </button>
        ))}
      </div>
    </div>
  );
}
