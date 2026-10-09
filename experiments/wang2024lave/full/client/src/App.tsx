import { useCallback, useEffect, useRef, useState } from 'react';
import { api, AppState } from './api';
import Gallery from './Gallery';
import Chat from './Chat';
import TimelineView from './Timeline';
import TrimWindow from './TrimWindow';
import Preview from './Preview';

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trimClipId, setTrimClipId] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const errTimer = useRef<number>(0);

  const showError = useCallback((e: unknown) => {
    setError(String((e as Error)?.message ?? e));
    window.clearTimeout(errTimer.current);
    errTimer.current = window.setTimeout(() => setError(null), 6000);
  }, []);

  /** Run a request that returns the new app state. */
  const act = useCallback(
    async (p: Promise<AppState>) => {
      try {
        setState(await p);
      } catch (e) {
        showError(e);
      }
    },
    [showError],
  );

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const s = await api.state();
        if (alive) setState(s);
      } catch {
        /* server restarting */
      }
    };
    tick();
    const t = window.setInterval(tick, 1500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  const preview = async () => {
    setPreviewBusy(true);
    try {
      const { url } = await api.post<{ url: string }>('/api/preview');
      setPreviewUrl(url);
    } catch (e) {
      showError(e);
    } finally {
      setPreviewBusy(false);
    }
  };

  if (!state) return <div className="loading">Loading…</div>;

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">System X</span>
        <span className="sub">language-augmented video editing</span>
      </header>
      <main className="main">
        <Gallery state={state} act={act} onError={showError} />
        <Chat state={state} act={act} />
      </main>
      <TimelineView
        state={state}
        act={act}
        onOpenTrim={setTrimClipId}
        onPreview={preview}
        previewBusy={previewBusy}
      />
      {trimClipId !== null && (
        <TrimWindow
          state={state}
          videoId={trimClipId}
          onClose={() => setTrimClipId(null)}
          setState={setState}
          onError={showError}
        />
      )}
      {previewUrl && <Preview url={previewUrl} onClose={() => setPreviewUrl(null)} />}
      {error && (
        <div className="toast" onClick={() => setError(null)}>
          {error}
        </div>
      )}
    </div>
  );
}
