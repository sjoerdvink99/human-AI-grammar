// Shows an artifact visual (r20 / r23) with a download link.
export function ImagePreview({ src, filename, title, onClose }: { src: string; filename: string; title: string; onClose(): void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <strong>{title}</strong>
          <div className="row">
            <a className="button primary" href={src} download={filename}>Download {filename}</a>
            <button onClick={onClose}>Close</button>
          </div>
        </div>
        <div className="modal-body">
          <img src={src} alt={title} />
        </div>
      </div>
    </div>
  );
}
