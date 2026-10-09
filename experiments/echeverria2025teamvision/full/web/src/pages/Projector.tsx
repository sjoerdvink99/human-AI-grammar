import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { VIZ_TITLES, type Analytics } from '../../../server/types.ts';
import { fetchAnalytics, fmt, useSessionEvents } from '../api.ts';
import { ExcerptPlayer } from '../components/VideoExcerpt.tsx';
import { Viz } from '../viz/index.tsx';

/**
 * Shared screen. Renders projected_overview_1*, projected_filtered_views_1* or projected_video_1,
 * whichever the educator last shared ([tool_2 execute]).
 */
export default function Projector() {
  const { id = '' } = useParams();
  const { session, share } = useSessionEvents(id);
  const [a, setA] = useState<Analytics | null>(null);

  useEffect(() => {
    if (share.kind !== 'visualisations') return setA(null);
    fetchAnalytics(id, share.interval.kind === 'whole' ? null : share.interval).then(setA);
  }, [id, share.kind === 'visualisations' ? share.at : null]);

  if (!session) return <div className="projector" />;
  return (
    <div className="projector">
      {share.kind === 'none' && <div className="idle">{session.name}<br /><span className="small">Waiting for the educator to share a view…</span></div>}
      {share.kind === 'visualisations' && (
        <>
          <h1>{share.scope === 'overview' ? 'Whole simulation' : share.interval.label}</h1>
          <div className="sub">{fmt(share.interval.start)}–{fmt(share.interval.end)}</div>
          <div className="panels" style={{ gridTemplateColumns: `repeat(${share.viz.length}, minmax(0, 1fr))` }}>
            {share.viz.map((k) => (
              <div key={k} className="panel">
                <h2>{VIZ_TITLES[k]}</h2>
                {a ? <Viz k={k} a={a} session={session} /> : null}
              </div>
            ))}
          </div>
        </>
      )}
      {share.kind === 'video' && (
        <>
          <h1>{share.interval.label}</h1>
          <div className="sub">Video {fmt(share.excerpt.start)}–{fmt(share.excerpt.end)}</div>
          <ExcerptPlayer key={share.at} sessionId={id} excerpt={share.excerpt} autoPlay />
        </>
      )}
    </div>
  );
}
