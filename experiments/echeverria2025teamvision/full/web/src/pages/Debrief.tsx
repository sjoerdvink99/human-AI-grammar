import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SPEECH_CODE_LABELS, VIZ_TITLES, type Analytics, type Interval, type SpeechSegment, type VizKey } from '../../../server/types.ts';
import { api, fetchAnalytics, fmt, post, useSessionEvents } from '../api.ts';
import { WHOLE } from '../intervals.ts';
import { Timeline } from '../components/Timeline.tsx';
import { ExcerptPlayer } from '../components/VideoExcerpt.tsx';
import { VIZ_HELP, VIZ_KEYS, Viz } from '../viz/index.tsx';
import { CODE_COLORS } from '../viz/CommNetwork.tsx';
import { StatusBadges } from './Home.tsx';

const MAX_SHARED = 3;

export default function Debrief() {
  const { id = '' } = useParams();
  const { session, share } = useSessionEvents(id);
  const [speech, setSpeech] = useState<SpeechSegment[]>([]);
  const [interval, setSelectedInterval] = useState<Interval | null>(null);
  /** *_1 visualisations: default full-simulation summary */
  const [overview, setOverview] = useState<Analytics | null>(null);
  /** *_2 visualisations: updated to interval_1 */
  const [filtered, setFiltered] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(false);
  /** overview_visualisations_1 / filtered_visualisations_1 (≤ 3 each) */
  const [overviewChoice, setOverviewChoice] = useState<VizKey[]>([]);
  const [filteredChoice, setFilteredChoice] = useState<VizKey[]>([]);
  const [err, setErr] = useState('');

  const ready = session?.processing.vad === 'done';
  const codingState = session?.processing.coding;
  const tagsKey = session ? session.eventTags.map((t) => t.id + t.t).join() : '';

  useEffect(() => {
    if (!ready) return;
    api<SpeechSegment[]>(`/api/sessions/${id}/speech`).then(setSpeech);
    fetchAnalytics(id, null).then(setOverview).catch((e) => setErr(e.message));
  }, [id, ready, codingState]);

  // [tool_2 select]: update the four visualisations to interval_1 and index the video excerpt
  useEffect(() => {
    if (!ready || !interval || interval.kind === 'whole') return setFiltered(null);
    let live = true;
    setLoading(true);
    fetchAnalytics(id, interval)
      .then((a) => live && setFiltered(a))
      .catch((e) => live && setErr(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [id, ready, codingState, interval?.kind, interval?.start, interval?.end]);

  // drop a selection whose tag was deleted
  useEffect(() => {
    if (session && interval?.tagId && !session.eventTags.some((t) => t.id === interval.tagId)) setSelectedInterval(null);
  }, [tagsKey]);

  const scope: 'overview' | 'filtered' = interval && interval.kind !== 'whole' ? 'filtered' : 'overview';
  const shown = scope === 'filtered' ? filtered : overview;
  const choice = scope === 'filtered' ? filteredChoice : overviewChoice;
  const setChoice = scope === 'filtered' ? setFilteredChoice : setOverviewChoice;
  const tag = useMemo(() => session?.eventTags.find((t) => t.id === interval?.tagId), [session, interval]);
  const notes = session && tag ? session.observationNotes.filter((n) => n.tagId === tag.id) : [];

  if (!session) return <div className="page muted">Loading…</div>;
  const iv = interval ?? WHOLE(session);

  const toggle = (k: VizKey) =>
    setChoice((c) => (c.includes(k) ? c.filter((x) => x !== k) : c.length >= MAX_SHARED ? c : [...c, k]));

  // [tool_2 execute]: show chosen visualisations / the clip on the projector
  const shareViz = async () => {
    setErr('');
    try {
      await post(`/api/sessions/${id}/share`, { kind: 'visualisations', scope, interval: iv, viz: choice });
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const shareVideo = async () => {
    if (!filtered?.videoExcerpt) return;
    await post(`/api/sessions/${id}/share`, { kind: 'video', interval: iv, excerpt: filtered.videoExcerpt });
  };

  return (
    <>
      <div className="topbar">
        <Link to="/">← Sessions</Link>
        <h1>{session.name}</h1>
        <span className="spacer" />
        <StatusBadges s={session} />
        <Link className="btn" to={`/tag/${id}`}>Tagging</Link>
        <a className="btn" href={`/projector/${id}`} target="_blank" rel="noreferrer">Open projector ↗</a>
      </div>
      <div className="page">
        {session.processing.asrProvider === 'sidecar' && (
          <div className="warn" style={{ marginBottom: 10 }}>
            No speech-recognition model is installed, so transcripts come from the demo's reference transcript (the text that was synthesised).
            Install the <code>whisper</code> CLI to use real speech recognition. Communication codes are still assigned by the language model.
          </div>
        )}
        {session.processing.message && session.processing.coding !== 'done' && <div className="warn" style={{ marginBottom: 10 }}>{session.processing.message}</div>}
        {!ready ? (
          <div className="card muted">Analytics appear once speech activity has been extracted from the microphone recordings.</div>
        ) : (
          <>
            <Timeline session={session} speech={speech} interval={iv} onSelect={setSelectedInterval} />
            <div className="selbar">
              <span className={`scope ${scope}`}>{scope === 'overview' ? 'Whole-simulation summary' : 'Filtered'}</span>
              <span className="label">{iv.label}</span>
              <span className="muted">{fmt(iv.start)}–{fmt(iv.end)}</span>
              {scope === 'filtered' && <button onClick={() => setSelectedInterval(null)}>Back to whole simulation</button>}
              <span style={{ flex: 1 }} />
              <span className="small muted">{choice.length}/{MAX_SHARED} chosen for projector</span>
              <button className="primary" disabled={choice.length === 0} onClick={shareViz}>Share on projector</button>
            </div>
            {err && <div className="warn" style={{ marginBottom: 10 }}>{err}</div>}
            <div className="debrief">
              <div className="viz-grid">
                {VIZ_KEYS.map((k) => {
                  const chosen = choice.includes(k);
                  return (
                    <div key={k} className={`viz-card ${chosen ? 'chosen' : ''} ${loading ? 'loading' : ''}`}>
                      <header>
                        <h2>{VIZ_TITLES[k]}</h2>
                        <label className="small row" title={`Choose up to ${MAX_SHARED} to share`}>
                          <input type="checkbox" checked={chosen} disabled={!chosen && choice.length >= MAX_SHARED} onChange={() => toggle(k)} />
                          Project
                        </label>
                      </header>
                      <p className="help">{VIZ_HELP[k]}</p>
                      <div className="viz-body">
                        {shown ? <Viz k={k} a={shown} session={session} /> : <div className="muted small">Loading…</div>}
                      </div>
                      {k === 'communication_network' && codingState !== 'done' && <div className="small muted">Communication codes: {codingState}</div>}
                    </div>
                  );
                })}
              </div>
              <aside className="stack">
                <div className="card stack">
                  <h3>Projector</h3>
                  <div className="small">
                    {share.kind === 'none' && <span className="muted">Nothing shared yet.</span>}
                    {share.kind === 'visualisations' && <>Showing {share.viz.map((v) => VIZ_TITLES[v]).join(', ')} — <em>{share.interval.label}</em></>}
                    {share.kind === 'video' && <>Playing clip {fmt(share.excerpt.start)}–{fmt(share.excerpt.end)} — <em>{share.interval.label}</em></>}
                  </div>
                  {share.kind !== 'none' && <button onClick={() => post(`/api/sessions/${id}/share`, { kind: 'none' })}>Clear projector</button>}
                </div>

                {scope === 'filtered' && (
                  <div className="card stack">
                    <h3>Video excerpt</h3>
                    {!session.hasVideo && <div className="small muted">No video recorded for this session.</div>}
                    {filtered?.videoExcerpt && (
                      <>
                        <ExcerptPlayer key={`${filtered.videoExcerpt.start}`} sessionId={id} excerpt={filtered.videoExcerpt} />
                        <button className="primary" onClick={shareVideo}>Show clip on projector</button>
                      </>
                    )}
                  </div>
                )}

                {tag && tag.kind === 'action' && (
                  <div className="card stack">
                    <h3>Tagged action · {fmt(tag.t)}</h3>
                    <strong>{tag.label}</strong>
                    {notes.length === 0 && <span className="small muted">No notes on this action.</span>}
                    {notes.map((n) => (
                      <div key={n.id} className="small">“{n.text}”</div>
                    ))}
                  </div>
                )}

                <div className="card">
                  <h3>Coded utterances ({shown?.utterances.length ?? 0})</h3>
                  <div className="utts">
                    {shown?.utterances.map((u) => {
                      const st = session.students.find((s) => s.id === u.student);
                      return (
                        <div key={u.id} className="utt">
                          <code className="muted">{fmt(u.start)}</code>
                          <div>
                            <span className="who" style={{ color: st?.color }}>{st?.name ?? u.student}</span>{' '}
                            {u.text}
                            {u.code ? (
                              <span className="code-chip" style={{ background: CODE_COLORS[u.code] }}>{SPEECH_CODE_LABELS[u.code]}</span>
                            ) : (
                              <span className="badge">uncoded</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </aside>
            </div>
          </>
        )}
      </div>
    </>
  );
}
