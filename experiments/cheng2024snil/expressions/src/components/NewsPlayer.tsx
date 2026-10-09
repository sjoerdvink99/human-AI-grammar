// Plays news (artifact multimodal): each episode = aligned clip + chart overlay + narration text.
import { useEffect, useRef, useState } from 'react';
import type { GameData, News } from '../../shared/types.ts';
import { ChartView } from './ChartView.tsx';
import { VideoCanvas } from './VideoCanvas.tsx';

const MIN_EPISODE_SEC = 8;

export function NewsPlayer({ news, game, focusEpisode }: { news: News; game: GameData; focusEpisode?: number | null }) {
  const [ep, setEp] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = useRef<number | null>(null);

  useEffect(() => { setEp(0); setElapsed(0); setPlaying(false); }, [news.version, news.storyId]);
  useEffect(() => {
    if (focusEpisode == null) return;
    const i = news.episodes.findIndex((e) => e.index === focusEpisode);
    if (i >= 0) { setEp(i); setElapsed(0); }
  }, [focusEpisode, news]);

  const episode = news.episodes[ep];
  const clipLen = episode ? episode.clip.videoEnd - episode.clip.videoStart : 0;
  const duration = Math.max(MIN_EPISODE_SEC, clipLen);

  useEffect(() => {
    if (!playing) { last.current = null; return; }
    let raf = 0;
    const tick = (now: number) => {
      const dt = last.current == null ? 0 : (now - last.current) / 1000;
      last.current = now;
      setElapsed((e) => {
        const n = e + dt;
        if (n >= duration) {
          if (ep < news.episodes.length - 1) { setEp(ep + 1); return 0; }
          setPlaying(false);
          return duration;
        }
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration, ep, news.episodes.length]);

  if (!episode) return null;
  const t = episode.clip.videoStart + Math.min(elapsed, clipLen);

  return (
    <div className="player">
      <div className="screen">
        <VideoCanvas game={game} t={t} highlightIds={episode.clip.eventIds} />
        <div className="overlay-chart"><ChartView spec={episode.chart} compact /></div>
        <div className="episode-badge">{ep + 1}/{news.episodes.length} · {episode.title}</div>
      </div>
      <div className="narration">{episode.text}</div>
      {episode.warnings.length > 0 && <div className="warn">⚠ {episode.warnings.join(' · ')}</div>}
      <div className="controls">
        <button onClick={() => { if (elapsed >= duration && ep === news.episodes.length - 1) { setEp(0); setElapsed(0); } setPlaying(!playing); }}>
          {playing ? '❚❚ Pause' : '▶ Play'}
        </button>
        <div className="timeline">
          {news.episodes.map((e, i) => (
            <button key={e.id} className={`seg ${i === ep ? 'active' : ''}`} onClick={() => { setEp(i); setElapsed(0); }} title={e.description}>
              <span className="seg-fill" style={{ width: i < ep ? '100%' : i === ep ? `${(elapsed / duration) * 100}%` : '0%' }} />
              <span className="seg-label">{i + 1}. {e.title}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
