import { useState } from 'react';
import type { Project } from '../../../shared/types.ts';
import { api } from '../api.ts';

/** Re-run process 1 with (optionally edited) video_metadata and thumbnail. */
export function ResimulateDialog({ project, onClose, onStarted }: { project: Project; onClose: () => void; onStarted: (p: Project) => void }) {
  const m = project.video_metadata;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="card modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const thumb = form.get('thumbnail');
          if (thumb instanceof File && !thumb.size) form.delete('thumbnail');
          setBusy(true);
          try { onStarted(await api.resimulate(project.id, form)); } catch (err) { setError((err as Error).message); setBusy(false); }
        }}
      >
        <h2>Re-simulate comments</h2>
        <p className="muted small">Edit the title, description or thumbnail to see how a different packaging changes the reaction. The current comments, including your replies and crafted personas, will be replaced.</p>
        <label>Title<input name="title" defaultValue={m.title} required /></label>
        <label>Description<textarea name="description" rows={4} defaultValue={m.description} /></label>
        <label>Tags<input name="tags" defaultValue={m.tags.join(', ')} /></label>
        <label>New thumbnail <span className="muted">(optional)</span><input type="file" name="thumbnail" accept="image/*" /></label>
        {error && <p className="error">{error}</p>}
        <div className="row-end">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Starting…' : 'Re-simulate'}</button>
        </div>
      </form>
    </div>
  );
}
