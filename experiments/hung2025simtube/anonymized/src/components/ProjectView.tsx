// The main view: video + metadata (r1, r2, r3, r10) on the left, question map (r20) in the centre,
// selected node with follow-up (process 2) on the right, ask bar (process 3) on top,
// pipeline inspector (process 1) at the bottom.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from '../../shared/types.ts';
import { api, fmtTime } from '../lib/api.ts';
import { AskBar } from './AskBar.tsx';
import { GraphView } from './GraphView.tsx';
import { NodePanel } from './NodePanel.tsx';
import { PipelineView } from './PipelineView.tsx';
import { TimedText } from './TimedText.tsx';

export function ProjectView({ id }: { id: string }) {
  const [p, setP] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'followup' | 'ask' | null>(null);
  const [showPipeline, setShowPipeline] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  const refresh = useCallback(() => api.get(id).then(setP).catch((e) => setError(String(e.message ?? e))), [id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Poll while process 1 runs.
  useEffect(() => {
    if (!p || (p.status !== 'running' && p.status !== 'created')) return;
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [p, refresh]);

  useEffect(() => {
    if (p?.status === 'ready') setShowPipeline(false);
  }, [p?.status]);

  const seek = (sec: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = sec;
    v.play().catch(() => {});
  };

  async function followUp(text: string) {
    if (!selectedId) return;
    setBusy('followup');
    setError(null);
    try {
      const next = await api.followUp(id, selectedId, text);
      setP(next);
      // select the newly composed child
      const added = next.graph!.nodes[next.graph!.nodes.length - 1];
      setSelectedId(added.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function ask(text: string) {
    setBusy('ask');
    setError(null);
    try {
      const next = await api.ask(id, text);
      setP(next);
      setSelectedId(next.graph!.nodes[next.graph!.nodes.length - 1].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function reanalyze() {
    await api.analyze(id);
    setShowPipeline(true);
    refresh();
  }

  if (!p) return <main className="loading">{error ?? 'Loading…'}</main>;
  const selected = p.graph?.nodes.find((n) => n.id === selectedId) ?? null;
  const running = p.status === 'running' || p.status === 'created';
  const doneStages = p.stages.filter((s) => s.status === 'done').length;

  return (
    <main className="project">
      <section className="left panel">
        <video ref={videoRef} src={p.videoFile} controls poster={p.thumbnail} />
        <div className="meta">
          <img src={p.thumbnail} alt="thumbnail" className="thumb" />
          <div>
            <h2>{p.metadata.title}</h2>
            <div className="muted">
              {p.metadata.channel}
              {p.metadata.publishedAt && ` · ${p.metadata.publishedAt}`} · {fmtTime(p.duration)} · {p.comments.length} comments
            </div>
            {p.metadata.url && (
              <a href={p.metadata.url} target="_blank" rel="noreferrer" className="muted">
                {p.metadata.url}
              </a>
            )}
          </div>
        </div>
        {p.metadata.description && <details className="desc"><summary>Description</summary><p>{p.metadata.description}</p></details>}
        {p.summary && (
          <div className="summary">
            <h4>Summary</h4>
            <p>
              <TimedText text={p.summary} onSeek={seek} />
            </p>
          </div>
        )}
      </section>

      <section className="center">
        <div className="center-head">
          <AskBar onAsk={ask} busy={busy === 'ask'} disabled={!p.graph || running || busy === 'followup'} />
          <span className="muted">{p.graph ? `map v${p.graph.version} · ${p.graph.nodes.length} nodes` : ''}</span>
        </div>
        {error && <p className="error">{error}</p>}
        {p.status === 'error' && (
          <p className="error">
            Analysis failed: {p.error} <button onClick={reanalyze}>Retry analysis</button>
          </p>
        )}
        {p.graph ? (
          <GraphView graph={p.graph} selectedId={selectedId} onSelect={setSelectedId} pendingParent={busy === 'followup' ? selectedId : null} />
        ) : (
          <div className="placeholder">
            {running ? (
              <>
                <div className="spinner" />
                <p>
                  Building the question map… ({doneStages}/{p.stages.length} steps)
                  <br />
                  <span className="muted">{p.stages.find((s) => s.status === 'running')?.label}</span>
                </p>
              </>
            ) : (
              <p className="muted">No question map.</p>
            )}
          </div>
        )}
        <div className={`drawer ${showPipeline ? 'open' : ''}`}>
          <button className="drawer-toggle" onClick={() => setShowPipeline(!showPipeline)}>
            {showPipeline ? '▾' : '▸'} Pipeline {running ? `(running ${doneStages}/${p.stages.length})` : ''}
            {!running && (
              <span
                className="link"
                onClick={(e) => {
                  e.stopPropagation();
                  reanalyze();
                }}
              >
                re-run analysis
              </span>
            )}
          </button>
          {showPipeline && <PipelineView p={p} onSeek={seek} />}
        </div>
      </section>

      {selected ? (
        <NodePanel key={selected.id} node={selected} comments={p.comments} onSeek={seek} onFollowUp={followUp} busy={busy === 'followup'} />
      ) : (
        <aside className="panel node-panel empty">
          <p className="muted">{p.graph ? 'Select a node in the map to read its answer, see what viewers said, and ask a follow-up.' : 'The map appears here when the analysis finishes.'}</p>
        </aside>
      )}
    </main>
  );
}
