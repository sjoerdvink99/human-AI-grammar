import type { SceneRecording } from '../types';

/** scene_recordings: shown as a table, one row per event. */
export function SceneTable({ recording, highlight }: { recording: SceneRecording; highlight?: Set<string> }) {
  return (
    <table className="scene-table">
      <thead>
        <tr>
          <th>t (s)</th>
          <th>actor</th>
          <th>event</th>
          <th>value</th>
          <th>speech</th>
        </tr>
      </thead>
      <tbody>
        {recording.rows.length === 0 && (
          <tr>
            <td colSpan={5} className="muted">
              nothing happened in this scene
            </td>
          </tr>
        )}
        {recording.rows.map((r, i) => (
          <tr
            key={i}
            className={
              (r.kind === 'say' && r.value === 'undefined' ? 'undef ' : '') +
              (r.utteranceId && highlight?.has(r.utteranceId) ? 'hl' : '')
            }
          >
            <td>{(r.t / 1000).toFixed(1)}</td>
            <td>
              <span className={`who ${r.actor}`}>{r.actor}</span>
            </td>
            <td>{r.kind}</td>
            <td>
              <span className={`chip ${r.kind}`}>{r.value}</span>
            </td>
            <td className="muted">{r.text ? `“${r.text}”` : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
