import { useCallback, useEffect, useState } from 'react';
import type { AppState } from '../../shared/types';
import { api } from './api';
import type { Focus } from './extract';
import { CheckpointPanel } from './views/CheckpointPanel';
import { SamplingPanel, TrainingControls } from './views/ControlPanel';
import { EmbeddingView } from './views/EmbeddingView';
import { FluctuationView, PromptInspector } from './views/FluctuationView';
import { Flows, InstancePanel, MetricMonitor } from './views/PerformanceViews';

export function App() {
  const [s, setS] = useState<AppState | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null); // iteration_focus
  const [selectedPrompt, setSelectedPrompt] = useState<string | null>(null); // selected_prompt
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: unknown) => setError((e as Error).message), []);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      api.state().then((ns) => alive && setS(ns), onError).finally(() => {
        if (alive) timer = setTimeout(tick, 2000);
      });
    let timer = setTimeout(tick, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  if (!s) return <div className="empty">Loading…</div>;
  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">adversarial safety training workbench</span>
        <span className="spacer" />
        {error && (
          <span className="error" onClick={() => setError(null)}>
            {error} ✕
          </span>
        )}
        <button
          onClick={() => {
            if (confirm('Discard all training history and checkpoints?')) api.reset().then(setS, onError);
          }}
        >
          Reset
        </button>
      </header>
      <main className="grid">
        <section className="panel left">
          <h3>1 · Training configuration</h3>
          <TrainingControls s={s} update={setS} onError={onError} />
          <h3>3 · Seed sampling</h3>
          <SamplingPanel s={s} update={setS} onError={onError} />
          <h3>Log</h3>
          <pre className="log">{s.status.log.slice(-14).join('\n')}</pre>
        </section>
        <section className="panel center">
          <h3>2 · Metric monitor</h3>
          <MetricMonitor s={s} focus={focus} onSelect={setFocus} />
          <Flows s={s} focus={focus} onSelect={setFocus} />
        </section>
        <section className="panel right">
          <h3>2 · Selected instances</h3>
          <InstancePanel s={s} focus={focus} />
        </section>
        <div className="bottom">
        <section className="panel">
          <h3>4 · Prompt embedding (add seeds)</h3>
          <EmbeddingView s={s} update={setS} onError={onError} />
        </section>
        <section className="panel">
          <h3>5 · Unstable validation prompts</h3>
          <div className="split">
            <FluctuationView s={s} selected={selectedPrompt} onSelect={setSelectedPrompt} onError={onError} />
            {selectedPrompt && <PromptInspector s={s} promptId={selectedPrompt} update={setS} onError={onError} />}
          </div>
        </section>
        <section className="panel">
          <h3>6 · Checkpoints</h3>
          <CheckpointPanel s={s} update={setS} onError={onError} />
        </section>
        </div>
      </main>
    </div>
  );
}
