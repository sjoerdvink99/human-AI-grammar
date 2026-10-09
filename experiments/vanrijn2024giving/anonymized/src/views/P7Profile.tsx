// Process 7: r15 -[tool_3 extract]-> r18
import { api } from '../api.ts';
import type { ViewProps } from '../App.tsx';
import type { ProfileSummary } from '../../shared/types.ts';
import { ErrorLine, Step, useAsync } from '../components.tsx';

export function P7Profile({ db, setDb }: ViewProps) {
  const a = useAsync();
  const p = db.profile;
  const stale = p && db.aggregates.image && new Date(db.aggregates.image.composedAt) > new Date(p.extractedAt);
  return (
    <Step id="r15 → r18" actor="tool_3 extract" title="Summarise the aggregated image ratings into a descriptor profile">
      <div className="row">
        <button
          disabled={a.busy || !db.aggregates.image}
          onClick={() =>
            a.run(async () => {
              const prof = await api.post<ProfileSummary>('/api/profile');
              setDb((d) => ({ ...d, profile: prof }));
            })
          }
        >
          {p ? 'Re-extract profile' : 'Extract profile'}
        </button>
        {!db.aggregates.image && <span className="muted">Needs image ratings (tab 5).</span>}
        {stale && <span className="badge warn">ratings changed since extraction</span>}
      </div>
      <ErrorLine error={a.error} />
      {p && <ProfileChart profile={p} />}
    </Step>
  );
}

/** Range plot on the 1..7 scale: line from min to max, dot at mean. */
export function ProfileChart({ profile }: { profile: ProfileSummary }) {
  const x = (v: number) => ((v - 1) / 6) * 100;
  return (
    <div className="profile">
      <div className="profile-axis">
        <span />
        <div className="ticks">
          {[1, 2, 3, 4, 5, 6, 7].map((t) => (
            <span key={t} style={{ left: x(t) + '%' }}>{t}</span>
          ))}
        </div>
        <span />
      </div>
      {profile.descriptors.map((d) => (
        <div key={d.descriptor} className="profile-row">
          <span className="name">{d.descriptor}</span>
          <div className="track">
            <span className="range" style={{ left: x(d.min) + '%', width: x(d.max) - x(d.min) + '%' }} />
            <span className="dot" style={{ left: x(d.mean) + '%' }} title={`mean ${d.mean}`} />
          </div>
          <small>
            {d.min.toFixed(1)}–{d.max.toFixed(1)}, μ {d.mean.toFixed(2)}, σ {d.sd.toFixed(2)}
          </small>
        </div>
      ))}
    </div>
  );
}
