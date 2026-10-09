import { useState } from 'react';
import type { GazeSource, Photo } from '../types';
import { recognitionAvailable } from '../speech';

export interface Settings {
  source: GazeSource;
  viewSeconds: number;
  maxTurns: number;
  showGazeDot: boolean;
}

function readPhoto(file: File, maxSide = 1600): Promise<Photo> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s);
      c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ id: crypto.randomUUID(), name: file.name, dataUrl: c.toDataURL('image/jpeg', 0.9), width: c.width, height: c.height });
    };
    img.onerror = reject;
    img.src = url;
  });
}

export function Setup(props: {
  photos: Photo[];
  setPhotos: (p: Photo[]) => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
  onStart: () => void;
}) {
  const { photos, setPhotos, settings, setSettings } = props;
  const [loading, setLoading] = useState(false);

  async function addFiles(files: FileList | null) {
    if (!files) return;
    setLoading(true);
    const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map((f) => readPhoto(f)));
    setPhotos([...photos, ...added]);
    setLoading(false);
  }

  return (
    <div className="setup">
      <h1>Look, then talk</h1>
      <p className="lede">
        Add some photos. The app follows where your eyes go while you look at each one, then talks with you about
        what caught your attention.
      </p>

      <section>
        <h2>1. Photos</h2>
        <label
          className="dropzone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
        >
          <input type="file" accept="image/*" multiple onChange={(e) => addFiles(e.target.files)} />
          {loading ? 'Loading…' : 'Drop photos here or click to choose'}
        </label>
        <div className="thumbs">
          {photos.map((p) => (
            <figure key={p.id}>
              <img src={p.dataUrl} alt={p.name} />
              <button className="x" title="Remove" onClick={() => setPhotos(photos.filter((x) => x.id !== p.id))}>
                ×
              </button>
            </figure>
          ))}
        </div>
      </section>

      <section>
        <h2>2. Gaze source</h2>
        <div className="segmented">
          {(['webcam', 'mouse'] as GazeSource[]).map((s) => (
            <button key={s} className={settings.source === s ? 'on' : ''} onClick={() => setSettings({ ...settings, source: s })}>
              {s === 'webcam' ? 'Webcam eye tracking' : 'Mouse (no camera)'}
            </button>
          ))}
        </div>
        <p className="hint">
          {settings.source === 'webcam'
            ? 'Sit about an arm’s length from the screen with your face well lit. Keep your head still while calibrating.'
            : 'The mouse pointer stands in for your gaze — useful for trying the app without a camera.'}
        </p>
      </section>

      <section>
        <h2>3. Options</h2>
        <div className="options">
          <label>
            Viewing time per photo
            <input
              type="number"
              min={3}
              max={60}
              value={settings.viewSeconds}
              onChange={(e) => setSettings({ ...settings, viewSeconds: Number(e.target.value) })}
            />
            s
          </label>
          <label>
            Answers per photo before closing
            <input
              type="number"
              min={1}
              max={10}
              value={settings.maxTurns}
              onChange={(e) => setSettings({ ...settings, maxTurns: Number(e.target.value) })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.showGazeDot}
              onChange={(e) => setSettings({ ...settings, showGazeDot: e.target.checked })}
            />
            Show gaze point while viewing
          </label>
        </div>
        {!recognitionAvailable && (
          <p className="hint warn">This browser has no speech recognition; you will type your answers instead (Chrome or Edge support speaking).</p>
        )}
      </section>

      <button className="primary big" disabled={photos.length === 0} onClick={props.onStart}>
        Calibrate and start
      </button>
    </div>
  );
}
