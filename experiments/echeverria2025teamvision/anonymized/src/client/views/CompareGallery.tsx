// r21* / r23* — one card per selected participant (output of tool_2 execute in P9 / P10).
import { DIALOGUE_ACTS } from '../../shared/types.ts';
import type { CompareCard } from '../../shared/tool2.ts';
import { ACT_COLORS } from '../util.ts';

interface Props {
  cards: CompareCard[];
  color: (p: string) => string;
  onClear: () => void;
  onRemove: (p: string) => void;
}

export function CompareGallery({ cards, color, onClear, onRemove }: Props) {
  if (!cards.length) return <div className="gallery-empty hint">Comparison: no participants selected.</div>;
  const maxSpeak = Math.max(1, ...cards.map((c) => c.speakingSeconds));
  const maxDist = Math.max(1, ...cards.map((c) => c.distance));
  return (
    <div className="gallery">
      <div className="card-title">
        Comparison ({cards[0].scope}) <button className="link" onClick={onClear}>clear</button>
      </div>
      <div className="cards">
        {cards.map((c) => (
          <div key={c.participant} className="ccard" style={{ borderTopColor: color(c.participant) }}>
            <div className="ccard-head">
              <b style={{ color: color(c.participant) }}>{c.participant}</b>
              <button className="x" onClick={() => onRemove(c.participant)}>×</button>
            </div>
            <Metric label="Speaking" value={`${c.speakingSeconds.toFixed(0)} s (${(c.speakingShare * 100).toFixed(0)}%)`} frac={c.speakingSeconds / maxSpeak} color={color(c.participant)} />
            <Metric label="Distance moved" value={`${c.distance} m`} frac={c.distance / maxDist} color={color(c.participant)} />
            <div className="metric"><span>Mean speed</span><span>{c.meanSpeed} m/s</span></div>
            <div className="metric"><span>Closest to</span><span>{c.closest ? `${c.closest.other} (${c.closest.seconds.toFixed(0)} s)` : '—'}</span></div>
            <div className="metric"><span>Utterances</span><span>{c.utteranceCount}</span></div>
            <div className="actbar">
              {DIALOGUE_ACTS.map((a) =>
                c.acts[a] ? <i key={a} title={`${a}: ${c.acts[a]}`} style={{ flex: c.acts[a], background: ACT_COLORS[a] }} /> : null,
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Metric({ label, value, frac, color }: { label: string; value: string; frac: number; color: string }) {
  return (
    <div className="metric bar">
      <span>{label}</span>
      <span>{value}</span>
      <div className="track"><div style={{ width: `${Math.min(100, frac * 100)}%`, background: color }} /></div>
    </div>
  );
}
