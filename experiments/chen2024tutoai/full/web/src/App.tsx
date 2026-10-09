import { useAppState } from './store';
import { UploadView } from './UploadView';
import { ExtractView } from './ExtractView';
import { ReviewView } from './ReviewView';

export function App() {
  const s = useAppState();
  return (
    <div className="app">
      <header className="topbar">
        <strong>System X</strong>
        <span className="muted">instructional video → mixed-media tutorial</span>
        <nav className="phases">
          {(['upload', 'extract', 'review'] as const).map((p, i) => (
            <span key={p} className={s.phase === p ? 'active' : ''}>
              {i + 1}. {p === 'upload' ? 'Video & transcript' : p === 'extract' ? 'AI extraction' : 'Review & complete'}
            </span>
          ))}
        </nav>
      </header>
      {s.phase === 'upload' && <UploadView />}
      {s.phase === 'extract' && <ExtractView />}
      {s.phase === 'review' && <ReviewView />}
    </div>
  );
}
