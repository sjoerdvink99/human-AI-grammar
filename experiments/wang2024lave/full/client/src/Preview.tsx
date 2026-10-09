import { useEffect } from 'react';

/** Process 15: edited_video_1 presented for review. */
export default function Preview({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal preview">
        <div className="panel-head">
          <h2>Edited video</h2>
          <div className="spacer" />
          <a href={url} download>
            <button>Download</button>
          </a>
          <button onClick={onClose}>Close</button>
        </div>
        <video src={url} controls autoPlay />
      </div>
    </div>
  );
}
