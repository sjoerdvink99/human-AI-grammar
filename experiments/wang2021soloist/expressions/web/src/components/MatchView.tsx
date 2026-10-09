import type { Match, Note, Region } from '../types';
import { PianoRoll } from './PianoRoll';
import { notesIn } from '../pipeline/match';

/** P3 tool_2 translate: matched_regions_1 → matched_regions_view_1. */
export function MatchView({ query, matches, regions, notes, onSelect, onPlay }: {
  query: Region;
  matches: Match[];
  regions: Region[];
  notes: Note[];
  onSelect: (id: string) => void;
  onPlay: (r: Region) => void;
}) {
  const byId = new Map(regions.map((r) => [r.id, r]));
  const rel = (r: Region) => notesIn(notes, r).map((n) => ({ ...n, start: n.start - r.start, end: n.end - r.start }));
  return (
    <div className="match-view">
      <div className="match-row query">
        <div className="match-meta"><b>{query.name}</b><span>query</span></div>
        <PianoRoll t0={0} t1={query.end - query.start} notes={rel(query)} width={240} height={56} labels={false} />
      </div>
      {matches.length === 0 && <p className="muted">No similar phrases found.</p>}
      {matches.map((m) => {
        const r = byId.get(m.regionId);
        if (!r) return null;
        return (
          <div className="match-row" key={m.regionId} onClick={() => onSelect(r.id)}>
            <div className="match-meta">
              <b>{r.name}</b>
              <div className="simbar"><div style={{ width: `${m.similarity * 100}%` }} /></div>
              <span>{(m.similarity * 100).toFixed(0)}% similar{m.transpose ? ` · ${m.transpose > 0 ? '+' : ''}${m.transpose} st` : ''}</span>
              <button onClick={(e) => { e.stopPropagation(); onPlay(r); }}>▶</button>
            </div>
            <PianoRoll t0={0} t1={r.end - r.start} notes={rel(r)} width={240} height={56} labels={false} />
          </div>
        );
      })}
    </div>
  );
}
