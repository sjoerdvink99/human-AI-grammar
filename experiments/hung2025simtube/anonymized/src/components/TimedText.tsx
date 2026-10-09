// Renders text with [m:ss] references as buttons that seek the video.
export function TimedText({ text, onSeek }: { text: string; onSeek: (sec: number) => void }) {
  const parts = text.split(/(\[(?:\d{1,2}:)?\d{1,2}:\d{2}\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = part.match(/^\[(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\]$/);
        if (!m) return <span key={i}>{part}</span>;
        const sec = Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        return (
          <button key={i} type="button" className="ts" onClick={() => onSeek(sec)}>
            {part.slice(1, -1)}
          </button>
        );
      })}
    </>
  );
}
