import { useEffect, useState } from 'react';
import { matchOverlapping, mean, outlineColor, renderOverlay } from '../lib/attention';
import type { HistoryRecord } from '../types';

/**
 * Shows r5 (maps), r6, r7 for the current version, and process 6: human select (r29 keyword) -> tool_1 extract (r30 map)
 * -> tool_4 match (r31* overlapping keywords) -> tool_1 translate (r32 overlay, shown in the image view).
 */
export function AttentionPanel({ current, onOverlay }: { current: HistoryRecord; onOverlay: (url: string | null) => void }) {
  const [selected, setSelected] = useState<number | null>(null); // r29
  const [overlapping, setOverlapping] = useState<{ index: number; score: number }[]>([]); // r31*

  useEffect(() => {
    setSelected(null);
    setOverlapping([]);
  }, [current.id]);

  useEffect(() => {
    if (selected === null) {
      onOverlay(null);
      setOverlapping([]);
      return;
    }
    const map = current.attention[selected]; // r30
    const matches = matchOverlapping(current.attention, selected);
    setOverlapping(matches);
    let live = true;
    renderOverlay(current.svg, map, matches.map((m) => current.attention[m.index])).then((url) => live && onOverlay(url));
    return () => {
      live = false;
    };
  }, [selected, current]);

  return (
    <div className="panel attention">
      <div className="row between">
        <h2>Keyword attention</h2>
        <span className="score" title="Share of keywords that are visibly present in the image">
          alignment <strong>{Math.round(current.alignment * 100)}%</strong>
        </span>
      </div>
      {current.attentionStale && <p className="hint warn">Maps were computed for the image before the region edit.</p>}
      <p className="hint">Where each keyword shows up in the image. Click a keyword to overlay it.</p>
      <div className="heatmaps">
        {current.keywords.map((k, i) => {
          const cov = mean(current.attention[i] ?? []);
          const ov = overlapping.findIndex((o) => o.index === i);
          return (
            <button
              key={i}
              className={`heat ${selected === i ? 'selected' : ''} ${cov < 0.01 ? 'missing' : ''}`}
              style={ov >= 0 ? { outline: `2px dashed ${outlineColor(ov)}` } : undefined}
              onClick={() => setSelected(selected === i ? null : i)}
              title={`${k.text}: covers ${Math.round(cov * 100)}% of the image`}
            >
              <img src={current.heatmaps[i]} alt="" />
              <span>{k.text}</span>
              <small>{cov < 0.01 ? 'not visible' : `${Math.round(cov * 100)}%`}</small>
            </button>
          );
        })}
      </div>
      {selected !== null && (
        <p className="hint">
          {overlapping.length
            ? <>Overlaps with: {overlapping.map((o, j) => <span key={o.index} className="tag" style={{ borderColor: outlineColor(j) }}>{current.keywords[o.index].text} ({o.score.toFixed(2)})</span>)}</>
            : 'No other keyword shares this region.'}
        </p>
      )}
    </div>
  );
}
