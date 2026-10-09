// [tool_4 translate] metrics + events + transcript → dashboard
import { useMemo, useRef, useState } from 'react';
import type { ConvEvent, RunMetrics, SavedRun } from '../types';
import { fmtMs, type RunAnalysis } from './analyze';

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

export function speakerColor(run: SavedRun, speakerId: string): string {
  return run.participants.find((p) => p.id === speakerId)?.color ?? '#888';
}

const EVENT_STYLE: Record<ConvEvent['type'], { label: string; glyph: string }> = {
  question: { label: 'Question', glyph: '?' },
  topic_shift: { label: 'Topic shift', glyph: '↷' },
  interjection: { label: 'Interjection', glyph: '!' },
  long_turn: { label: 'Long turn', glyph: '≡' },
  short_reply: { label: 'Short reply', glyph: '·' },
  snippet_start: { label: 'Segment start', glyph: '▸' },
};

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="tile" title={hint}>
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

function SpeakingBars({ run, m }: { run: SavedRun; m: RunMetrics }) {
  const max = Math.max(...m.perSpeaker.map((s) => s.speakingMs), 1);
  return (
    <div className="chart">
      <h4>Speaking time by participant</h4>
      {m.perSpeaker.map((s) => (
        <div className="bar-row" key={s.id} title={`${s.name}: ${fmtMs(s.speakingMs)} · ${s.turns} turns · ${s.words} words · sentiment ${s.sentiment.toFixed(2)}`}>
          <span className="bar-label">{s.name}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(s.speakingMs / max) * 100}%`, background: speakerColor(run, s.id) }} />
          </span>
          <span className="bar-value">
            {Math.round(s.share * 100)}% · {s.turns}t
          </span>
        </div>
      ))}
    </div>
  );
}

function LineChart({ title, series, min, max, zeroLine, onPick, dur }: { title: string; series: { t: number; value: number; entryId: string }[]; min: number; max: number; zeroLine?: boolean; onPick: (id: string) => void; dur: number }) {
  const W = 520;
  const H = 120;
  const P = 24;
  const [hover, setHover] = useState<number | null>(null);
  const x = (t: number) => P + (t / Math.max(dur, 1)) * (W - 2 * P);
  const y = (v: number) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  const d = series.map((s, i) => `${i ? 'L' : 'M'}${x(s.t).toFixed(1)},${y(s.value).toFixed(1)}`).join(' ');
  return (
    <div className="chart">
      <h4>{title}</h4>
      <svg viewBox={`0 0 ${W} ${H}`} className="line-chart" onMouseLeave={() => setHover(null)}>
        <line x1={P} x2={W - P} y1={y(max)} y2={y(max)} className="grid" />
        <line x1={P} x2={W - P} y1={y(min)} y2={y(min)} className="axis" />
        {zeroLine && <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} className="grid" />}
        <text x={2} y={y(max) + 4} className="tick">{max}</text>
        <text x={2} y={y(min) + 4} className="tick">{min}</text>
        <path d={d} fill="none" stroke={SERIES[0]} strokeWidth={2} />
        {series.map((s, i) => (
          <g key={s.entryId} onMouseEnter={() => setHover(i)} onClick={() => onPick(s.entryId)} style={{ cursor: 'pointer' }}>
            <circle cx={x(s.t)} cy={y(s.value)} r={8} fill="transparent" />
            <circle cx={x(s.t)} cy={y(s.value)} r={hover === i ? 4 : 2.5} fill={SERIES[0]} stroke="#fff" strokeWidth={1} />
          </g>
        ))}
        {hover !== null && series[hover] && (
          <g>
            <line x1={x(series[hover].t)} x2={x(series[hover].t)} y1={P} y2={H - P} className="crosshair" />
            <text x={Math.min(x(series[hover].t) + 6, W - 90)} y={P - 6} className="tick strong">
              {fmtMs(series[hover].t)} · {series[hover].value.toFixed(2)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

function Timeline({ a, onPick, focus }: { a: RunAnalysis; onPick: (id: string) => void; focus: string | null }) {
  const { run, metrics: m, events } = a;
  const speakers = m.perSpeaker;
  const W = 760;
  const lane = 24;
  const left = 90;
  const top = 22;
  const H = top + speakers.length * lane + 10;
  const dur = Math.max(m.durationMs, 1);
  const x = (t: number) => left + (t / dur) * (W - left - 10);
  const entries = run.transcript.filter((e) => e.kind !== 'system');
  return (
    <div className="chart">
      <h4>Timeline — turns by speaker with detected events (click to jump to transcript)</h4>
      <svg viewBox={`0 0 ${W} ${H}`} className="timeline">
        {events
          .filter((e) => e.type === 'snippet_start')
          .map((e) => (
            <g key={e.entryId}>
              <line x1={x(e.t)} x2={x(e.t)} y1={top - 4} y2={H} className="segment-line" />
              <title>{e.detail}</title>
            </g>
          ))}
        {speakers.map((s, i) => (
          <text key={s.id} x={4} y={top + i * lane + 16} className="tick">
            {s.name.slice(0, 12)}
          </text>
        ))}
        {entries.map((e) => {
          const i = speakers.findIndex((s) => s.id === e.speakerId);
          return (
            <rect
              key={e.id}
              x={x(e.t)}
              y={top + i * lane + 4}
              width={Math.max(2, x(e.t + e.durationMs) - x(e.t) - 2)}
              height={lane - 8}
              rx={3}
              fill={speakerColor(run, e.speakerId)}
              opacity={focus && focus !== e.id ? 0.45 : 1}
              stroke={e.kind !== 'scripted' ? '#191919' : 'none'}
              strokeDasharray={e.kind === 'impromptu' ? '3 2' : undefined}
              onClick={() => onPick(e.id)}
              style={{ cursor: 'pointer' }}
            >
              <title>{`${fmtMs(e.t)} ${e.speakerName} [${e.kind}]: ${e.text}`}</title>
            </rect>
          );
        })}
        {events
          .filter((e) => e.type !== 'snippet_start' && e.type !== 'short_reply')
          .map((e, k) => (
            <g key={`${e.entryId}-${e.type}-${k}`} onClick={() => onPick(e.entryId)} style={{ cursor: 'pointer' }}>
              <text x={x(e.t)} y={top - 8} className="event-glyph">
                {EVENT_STYLE[e.type].glyph}
              </text>
              <title>{`${EVENT_STYLE[e.type].label}: ${e.detail}`}</title>
            </g>
          ))}
      </svg>
      <div className="legend">
        {Object.entries(EVENT_STYLE)
          .filter(([k]) => k !== 'short_reply')
          .map(([k, v]) => (
            <span key={k}>
              <b>{v.glyph}</b> {v.label}
            </span>
          ))}
        <span>outlined = human/interjection · dashed = impromptu</span>
      </div>
    </div>
  );
}

export function Dashboard({ a }: { a: RunAnalysis }) {
  const { run, metrics: m, events } = a;
  const [focus, setFocus] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const eventsByEntry = useMemo(() => {
    const map = new Map<string, ConvEvent[]>();
    events.forEach((e) => map.set(e.entryId, [...(map.get(e.entryId) ?? []), e]));
    return map;
  }, [events]);
  const pick = (id: string) => {
    setFocus(id);
    listRef.current?.querySelector(`[data-entry="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  return (
    <div className="dashboard">
      <div className="tiles">
        <Tile label="turns" value={String(m.turns)} />
        <Tile label="est. duration" value={fmtMs(m.durationMs)} />
        <Tile label="participation balance" value={m.participationBalance.toFixed(2)} hint="Normalized entropy of speaking-time shares: 1 = everyone speaks equally" />
        <Tile label="mean sentiment" value={m.meanSentiment.toFixed(2)} hint="Lexicon-based, −1..1" />
        <Tile label="topic coherence" value={m.topicCoherence.toFixed(2)} hint="Mean word overlap of each turn with the preceding three, 0..1" />
        <Tile label="questions / shifts / interjections" value={`${m.eventCounts.question} / ${m.eventCounts.topic_shift} / ${m.eventCounts.interjection}`} />
      </div>
      <Timeline a={a} onPick={pick} focus={focus} />
      <div className="chart-grid">
        <SpeakingBars run={run} m={m} />
        <LineChart title="Sentiment over time (−1..1)" series={m.sentimentSeries} min={-1} max={1} zeroLine onPick={pick} dur={m.durationMs} />
        <LineChart title="Topic coherence over time (0..1)" series={m.coherenceSeries} min={0} max={1} onPick={pick} dur={m.durationMs} />
      </div>
      <div className="chart">
        <h4>Transcript</h4>
        <div className="transcript dash-transcript" ref={listRef}>
          {run.transcript.map((e) => (
            <div key={e.id} data-entry={e.id} className={`entry kind-${e.kind} ${focus === e.id ? 'focused' : ''}`} onClick={() => setFocus(e.id)}>
              {e.kind === 'system' ? (
                <em>{e.text}</em>
              ) : (
                <>
                  <span className="time">{fmtMs(e.t)}</span>
                  <b style={{ borderBottom: `3px solid ${speakerColor(run, e.speakerId)}` }}>{e.speakerName}</b>
                  {e.kind !== 'scripted' && <span className="badge">{e.kind}</span>}
                  {(eventsByEntry.get(e.id) ?? []).map((ev, i) => (
                    <span key={i} className="badge event" title={ev.detail}>
                      {EVENT_STYLE[ev.type].label}
                    </span>
                  ))}
                  <div>{e.text}</div>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Side-by-side comparison of several runs. */
export function ComparisonTable({ analyses }: { analyses: RunAnalysis[] }) {
  return (
    <table className="compare">
      <thead>
        <tr>
          <th>Run</th>
          <th>Turns</th>
          <th>Duration</th>
          <th>Balance</th>
          <th>Sentiment</th>
          <th>Coherence</th>
          <th>Questions</th>
          <th>Topic shifts</th>
          <th>Interjections</th>
          <th>Most talkative</th>
        </tr>
      </thead>
      <tbody>
        {analyses.map(({ run, metrics: m }) => {
          const top = [...m.perSpeaker].sort((a, b) => b.share - a.share)[0];
          return (
            <tr key={run.id}>
              <td>{run.name}</td>
              <td>{m.turns}</td>
              <td>{fmtMs(m.durationMs)}</td>
              <td>{m.participationBalance.toFixed(2)}</td>
              <td>{m.meanSentiment.toFixed(2)}</td>
              <td>{m.topicCoherence.toFixed(2)}</td>
              <td>{m.eventCounts.question}</td>
              <td>{m.eventCounts.topic_shift}</td>
              <td>{m.eventCounts.interjection}</td>
              <td>{top ? `${top.name} (${Math.round(top.share * 100)}%)` : '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
