import type { AppState, Essay } from '../../shared/types';
import { criterionColor } from '../api';

interface Props {
  state: AppState;
  essay: Essay;
  activeConsiderationId: string | null;
  onSelectConsideration: (id: string | null) => void;
  onJump: (sentenceIndex: number) => void;
}

/**
 * evidence_map_1: a visual overview of where relevant evidence appears in the essay.
 * Rows = guiding questions (grouped by criterion), columns = sentence positions from start to end.
 */
export default function EvidenceMap({ state, essay, activeConsiderationId, onSelectConsideration, onJump }: Props) {
  const n = essay.sentences.length || 1;
  const LABEL = 44, ROW = 12, W = 560;
  const cw = (W - LABEL) / n;
  const qs = state.considerations;
  const H = qs.length * ROW + 16;
  const spans = state.evidenceSpans.filter((s) => s.essayId === essay.id);

  return (
    <div className="evidence-map">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" preserveAspectRatio="xMinYMin meet">
        {qs.map((q, r) => {
          const color = criterionColor(state, q.criterionId);
          const active = q.id === activeConsiderationId;
          const dim = activeConsiderationId && !active;
          return (
            <g key={q.id} opacity={dim ? 0.35 : 1}>
              <title>{q.question}</title>
              <rect
                x={0}
                y={r * ROW}
                width={W}
                height={ROW}
                fill={active ? '#eef3ff' : r % 2 ? '#fafafa' : '#fff'}
                onClick={() => onSelectConsideration(active ? null : q.id)}
                style={{ cursor: 'pointer' }}
              />
              <text x={4} y={r * ROW + 9} className="map-label" fill={color} onClick={() => onSelectConsideration(active ? null : q.id)} style={{ cursor: 'pointer' }}>
                {q.id}
              </text>
              {spans
                .filter((s) => s.considerationId === q.id)
                .map((s) => (
                  <rect
                    key={s.sentenceIndex}
                    x={LABEL + s.sentenceIndex * cw + 0.5}
                    y={r * ROW + 2}
                    width={Math.max(2, cw - 1)}
                    height={ROW - 4}
                    rx={2}
                    fill={color}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      onSelectConsideration(q.id);
                      onJump(s.sentenceIndex);
                    }}
                  >
                    <title>{`S${s.sentenceIndex + 1}: ${s.text}\n→ ${s.rationale}`}</title>
                  </rect>
                ))}
            </g>
          );
        })}
        <text x={LABEL} y={H - 3} className="axis">start of essay</text>
        <text x={W - 2} y={H - 3} textAnchor="end" className="axis">end ({n} sentences)</text>
      </svg>
    </div>
  );
}
