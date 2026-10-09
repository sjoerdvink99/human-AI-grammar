import { useEffect, useRef, useState } from 'react';

/** Plays the audio_clip (a window of the original video's sound). */
export function ClipPlayer({ videoUrl, start, end }: { videoUrl: string; start: number; end: number }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => ref.current?.pause(), []);
  if (!videoUrl) return null;
  const play = () => {
    const a = (ref.current ??= new Audio(videoUrl));
    a.currentTime = start;
    const stop = () => {
      if (a.currentTime >= end) { a.pause(); setPlaying(false); a.removeEventListener('timeupdate', stop); }
    };
    a.addEventListener('timeupdate', stop);
    void a.play().then(() => setPlaying(true));
  };
  return (
    <button className="small-btn" onClick={play} disabled={playing}>
      {playing ? '♪ playing…' : `▶ Play clip (${(end - start).toFixed(1)} s)`}
    </button>
  );
}
