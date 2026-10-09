// tool_4 translate: metrics (evaluation record) -> dashboard (artifact visual)
import type { Metrics, TurnKind } from '../../shared/types.ts';
import { avatarById } from '../assets.ts';

const KIND_COLORS: Record<TurnKind, string> = {
  agent: '#4f7cff',
  human: '#374151',
  impromptu: '#f0a43a',
  autonomous: '#9b6bff',
  system: '#aaa',
};
const pct = (x: number) => `${Math.round(x * 100)}%`;

function Bars({ rows, max, fmt }: { rows: { label: string; value: number; color: string }[]; max: number; fmt?: (v: number) => string }) {
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.label} className="bar-row">
          <span className="bar-label">{r.label}</span>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${max ? (r.value / max) * 100 : 0}%`, background: r.color }} />
          </div>
          <span className="bar-value">{fmt ? fmt(r.value) : r.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard({ metrics, snippetTitles }: { metrics: Metrics; snippetTitles?: Record<string, string> }) {
  if (!metrics.totalTurns) return <p className="hint">No turns yet in the selected run(s).</p>;
  const color = (id: string) => (id === 'human' ? KIND_COLORS.human : avatarById(id)?.color ?? '#888');
  const maxTurns = Math.max(...metrics.speakers.map((s) => s.turns));
  const kinds = (Object.keys(metrics.kinds) as TurnKind[]).filter((k) => k !== 'system');
  return (
    <div className="dashboard">
      <div className="tiles">
        <Tile label="Turns" value={metrics.totalTurns} />
        <Tile label="Words" value={metrics.totalWords} />
        <Tile label="Words / turn" value={metrics.avgWordsPerTurn.toFixed(1)} />
        <Tile label="Human word share" value={pct(metrics.humanWordShare)} />
        <Tile label="Agent balance" value={metrics.agentBalance.toFixed(2)} hint="1 = all agents took equally many turns" />
        <Tile label="Avg. gap between turns" value={`${metrics.avgGapSec.toFixed(1)} s`} />
        <Tile label="Duration" value={`${Math.floor(metrics.durationSec / 60)}m ${metrics.durationSec % 60}s`} />
      </div>
      <div className="charts">
        <div>
          <h4>Turns per speaker</h4>
          <Bars rows={metrics.speakers.map((s) => ({ label: s.speakerName, value: s.turns, color: color(s.speakerId) }))} max={maxTurns} />
        </div>
        <div>
          <h4>Share of words</h4>
          <Bars rows={metrics.speakers.map((s) => ({ label: s.speakerName, value: s.share, color: color(s.speakerId) }))} max={1} fmt={pct} />
        </div>
        <div>
          <h4>Turn types</h4>
          <Bars rows={kinds.map((k) => ({ label: k, value: metrics.kinds[k], color: KIND_COLORS[k] }))} max={Math.max(1, ...kinds.map((k) => metrics.kinds[k]))} />
        </div>
        <div>
          <h4>Turns per snippet</h4>
          <Bars
            rows={metrics.snippetsVisited.map((s) => ({ label: snippetTitles?.[s.snippetId] ?? s.snippetId, value: s.turns, color: '#5a6b7d' }))}
            max={Math.max(1, ...metrics.snippetsVisited.map((s) => s.turns))}
          />
        </div>
      </div>
      {metrics.perRun.length > 1 && (
        <table className="table">
          <thead>
            <tr>
              <th>Run</th>
              <th>Turns</th>
              <th>Human turns</th>
              <th>Interventions</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {metrics.perRun.map((r) => (
              <tr key={r.runId}>
                <td>{r.label}</td>
                <td>{r.turns}</td>
                <td>{r.humanTurns}</td>
                <td>{r.interventions}</td>
                <td>{r.durationSec}s</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="tile" title={hint}>
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}
