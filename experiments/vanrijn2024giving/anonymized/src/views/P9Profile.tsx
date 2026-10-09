// Process 9: r18 + r15 + r3* -[human specify]-> r22 -[tool_3 match]-> r23* + r24*
import { useState } from 'react';
import type { MatchResult } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { ViewProps } from '../App.tsx';
import { ErrorLine, Step, useAsync } from '../components.tsx';
import { ResultList } from './P8Similar.tsx';

export function P9Profile({ db }: ViewProps) {
  const p = db.profile;
  // r22 — target value per descriptor; undefined = not part of the query
  const [target, setTarget] = useState<Record<string, number | undefined>>(() =>
    Object.fromEntries((p?.descriptors ?? []).map((d) => [d.descriptor, undefined])),
  );
  const [results, setResults] = useState<MatchResult[]>([]);
  const a = useAsync();
  if (!p) return <p className="muted">Extract the profile first (tab 7).</p>;
  const active = Object.entries(target).filter(([, v]) => v !== undefined) as [string, number][];

  return (
    <div className="split">
      <Step id="r18 → r22" actor="human specify" title="Set target values (range and mean from the profile)">
        {p.descriptors.map((d) => {
          const v = target[d.descriptor];
          const on = v !== undefined;
          return (
            <div key={d.descriptor} className={'slider-row ' + (on ? '' : 'off')}>
              <label>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => setTarget((t) => ({ ...t, [d.descriptor]: e.target.checked ? d.mean : undefined }))}
                />
                {d.descriptor}
              </label>
              <div className="slider-wrap">
                <span
                  className="range-hint"
                  style={{ left: ((d.min - 1) / 6) * 100 + '%', width: ((d.max - d.min) / 6) * 100 + '%' }}
                  title={`observed ${d.min}–${d.max}`}
                />
                <input
                  type="range"
                  min={1}
                  max={7}
                  step={0.1}
                  value={v ?? d.mean}
                  onChange={(e) => setTarget((t) => ({ ...t, [d.descriptor]: Number(e.target.value) }))}
                />
              </div>
              <span className="val">{on ? v!.toFixed(1) : '—'}</span>
            </div>
          );
        })}
        <div className="row">
          <button
            disabled={active.length === 0 || a.busy}
            onClick={() =>
              a.run(async () => setResults(await api.post<MatchResult[]>('/api/match/profile', { target: Object.fromEntries(active) })))
            }
          >
            Find matching items
          </button>
          <span className="muted">{active.length} descriptor(s) in query</span>
        </div>
        <ErrorLine error={a.error} />
      </Step>
      <Step id="r22 + r15 + r3 → r23 + r24" actor="tool_3 match" title="Items whose rated profile is closest">
        {results.length === 0 && <p className="muted">No query run yet.</p>}
        <ResultList db={db} results={results} />
      </Step>
    </div>
  );
}
