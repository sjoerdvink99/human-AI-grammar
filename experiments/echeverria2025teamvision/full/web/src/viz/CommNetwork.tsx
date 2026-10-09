import { SPEECH_CODES, SPEECH_CODE_LABELS, type Analytics } from '../../../server/types.ts';

export const CODE_COLORS: Record<string, string> = {
  information_sharing: '#1971c2',
  task_allocation: '#e8590c',
  questioning: '#f08c00',
  acknowledgement: '#2f9e44',
  escalation: '#c92a2a',
  patient_communication: '#862e9c',
};

/** tool_2 [translate]: code_cooccurrences_1 → communication_network_1 */
export function CommNetwork({ a }: { a: Analytics }) {
  const W = 440, H = 330, cx = W / 2, cy = H / 2 + 4, R = 112;
  const pos = Object.fromEntries(
    SPEECH_CODES.map((c, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / SPEECH_CODES.length;
      return [c, { x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang) }];
    }),
  );
  const maxCount = Math.max(1, ...Object.values(a.codeCounts));
  const maxCo = Math.max(1, ...a.codeCooccurrences.map((e) => e.count));
  const total = Object.values(a.codeCounts).reduce((x, y) => x + y, 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="viz">
      {a.codeCooccurrences.map((e) => (
        <line key={e.a + e.b} x1={pos[e.a].x} y1={pos[e.a].y} x2={pos[e.b].x} y2={pos[e.b].y}
          stroke="#868e96" strokeOpacity={0.3 + 0.5 * (e.count / maxCo)} strokeWidth={1 + 9 * (e.count / maxCo)}>
          <title>{SPEECH_CODE_LABELS[e.a]} + {SPEECH_CODE_LABELS[e.b]}: co-occur in {e.count} window(s)</title>
        </line>
      ))}
      {SPEECH_CODES.map((c) => {
        const r = a.codeCounts[c] ? 10 + 22 * Math.sqrt(a.codeCounts[c] / maxCount) : 6;
        return (
          <g key={c} opacity={a.codeCounts[c] ? 1 : 0.35}>
            <circle cx={pos[c].x} cy={pos[c].y} r={r} fill={CODE_COLORS[c]}>
              <title>{SPEECH_CODE_LABELS[c]}: {a.codeCounts[c]} utterances</title>
            </circle>
            <text x={pos[c].x} y={pos[c].y + 4} textAnchor="middle" className="node-label">{a.codeCounts[c] || ''}</text>
            <text x={pos[c].x} y={pos[c].y + (pos[c].y < cy ? -r - 6 : r + 14)} textAnchor="middle" className="axis-label strong">{SPEECH_CODE_LABELS[c]}</text>
          </g>
        );
      })}
      {total === 0 && <text x={cx} y={cy} textAnchor="middle" className="axis-label muted">No coded utterances in this interval</text>}
    </svg>
  );
}
