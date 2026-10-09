import type { Region, Stage } from '../types';
import { STAGES } from '../types';
import { STAGE_COLOR } from '../pipeline/stages';

/** tool_2 translate: region_stages → progress_view (visual). */
export function ProgressView({ regions, stages, duration, width, version, onSelect }: {
  regions: Region[];
  stages: Record<string, Stage>;
  duration: number;
  width: number;
  version: number;
  onSelect: (id: string) => void;
}) {
  const counts = STAGES.map((s) => ({ s, n: regions.filter((r) => (stages[r.id] ?? 'new') === s).length }));
  const total = Math.max(1, regions.length);
  return (
    <div className="progress-view" data-version={version}>
      <div className="progress-bar">
        {counts.filter((c) => c.n > 0).map((c) => (
          <div key={c.s} style={{ width: `${(100 * c.n) / total}%`, background: STAGE_COLOR[c.s] }} title={`${c.s}: ${c.n}`} />
        ))}
      </div>
      <div className="legend">
        {counts.map((c) => (
          <span key={c.s}><i style={{ background: STAGE_COLOR[c.s] }} />{c.s} <b>{c.n}</b></span>
        ))}
      </div>
      <svg width={width} height={14}>
        {regions.map((r) => (
          <rect key={r.id} x={(r.start / duration) * width} y={1} height={12} rx={2}
            width={Math.max(2, ((r.end - r.start) / duration) * width - 1)}
            fill={STAGE_COLOR[stages[r.id] ?? 'new']} style={{ cursor: 'pointer' }} onClick={() => onSelect(r.id)}>
            <title>{`${r.name}: ${stages[r.id] ?? 'new'}`}</title>
          </rect>
        ))}
      </svg>
    </div>
  );
}
