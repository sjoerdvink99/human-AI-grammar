import * as d3 from 'd3';
import type { PredictionRow, Prompt, SortMode } from '../../shared/types';
import { promptShortName, type ClusterInfo } from '../lib/colors';

interface Props {
  prompts: Prompt[];
  predictions: PredictionRow[];
  info: ClusterInfo;
  sortMode: SortMode;
  selectedWord: string | null;
  onSelectWord: (w: string | null) => void;
  matchKeys: Set<string>;
}

const COL_W = 120, GAP = 46, BOX_H = 18, TOP = 40, NEIGHBOURS = 2;

/**
 * set_view: one column of predictions per prompt; identical words in adjacent columns are connected.
 * [tool_1 modify] (process 2): the selected word's occurrences are connected and aligned across columns.
 *  - probability mode: vertical position encodes probability (log scale), so connector slopes show differences.
 *  - rank mode: rows are ranks and columns are shifted so the selected word lines up; ±2 neighbours are revealed.
 */
export function SetView({ prompts, predictions, info, sortMode, selectedWord, onSelectWord, matchKeys }: Props) {
  const cols = prompts.map((p) => predictions.filter((r) => r.promptId === p.id).sort((a, b) => b.probability - a.probability));
  if (!predictions.length) return <div className="empty">No predictions match the current filters.</div>;
  const maxLen = d3.max(cols, (c) => c.length) ?? 0;

  // y positions per column
  const ys: number[][] = [];
  let height: number;
  if (sortMode === 'probability') {
    const minP = d3.min(predictions, (r) => r.probability) ?? 0.001;
    const maxP = d3.max(predictions, (r) => r.probability) ?? 1;
    const span = Math.max(300, maxLen * (BOX_H + 2));
    const y = d3.scaleLog().domain([maxP, Math.max(minP, 1e-6)]).range([TOP, TOP + span]);
    for (const c of cols) {
      const col: number[] = [];
      c.forEach((r, i) => col.push(Math.max(y(r.probability), i ? col[i - 1] + BOX_H + 1 : TOP)));
      ys.push(col);
    }
    height = (d3.max(ys.flat()) ?? TOP) + BOX_H + 20;
  } else {
    const selIdx = cols.map((c) => c.findIndex((r) => r.word === selectedWord));
    const anchor = d3.max(selIdx) ?? -1;
    for (let j = 0; j < cols.length; j++) {
      const shift = selectedWord && selIdx[j] >= 0 ? anchor - selIdx[j] : 0;
      ys.push(cols[j].map((_, i) => TOP + (i + shift) * (BOX_H + 2)));
    }
    height = (d3.max(ys.flat()) ?? TOP) + BOX_H + 20;
  }
  const width = cols.length * (COL_W + GAP);
  const x = (j: number) => j * (COL_W + GAP) + 4;

  // connectors between identical words in adjacent columns
  const links: { x1: number; y1: number; x2: number; y2: number; word: string }[] = [];
  for (let j = 0; j + 1 < cols.length; j++) {
    const next = new Map(cols[j + 1].map((r, i) => [r.word, i]));
    cols[j].forEach((r, i) => {
      const k = next.get(r.word);
      if (k !== undefined) links.push({ x1: x(j) + COL_W, y1: ys[j][i] + BOX_H / 2, x2: x(j + 1), y2: ys[j + 1][k] + BOX_H / 2, word: r.word });
    });
  }
  // when the selected word skips a column, also connect across the gap
  if (selectedWord) {
    const occ = cols.map((c, j) => ({ j, i: c.findIndex((r) => r.word === selectedWord) })).filter((o) => o.i >= 0);
    for (let t = 0; t + 1 < occ.length; t++) {
      const a = occ[t], b = occ[t + 1];
      if (b.j - a.j > 1) links.push({ x1: x(a.j) + COL_W, y1: ys[a.j][a.i] + BOX_H / 2, x2: x(b.j), y2: ys[b.j][b.i] + BOX_H / 2, word: selectedWord });
    }
  }

  const neighbour = (j: number, i: number) => {
    if (!selectedWord || sortMode !== 'rank') return true;
    const s = cols[j].findIndex((r) => r.word === selectedWord);
    return s >= 0 && Math.abs(i - s) <= NEIGHBOURS;
  };
  const maxP = d3.max(predictions, (r) => r.probability) ?? 1;

  return (
    <svg width={width} height={height} className="setview" onClick={() => onSelectWord(null)}>
      {prompts.map((p, j) => (
        <text key={p.id} x={x(j) + COL_W / 2} y={TOP - 14} textAnchor="middle" className="col-label">
          <title>{p.text}</title>
          {promptShortName(p)}
        </text>
      ))}
      {links.map((l, i) => {
        const sel = l.word === selectedWord;
        if (selectedWord && !sel) return <path key={i} d={curve(l)} className="link faded" />;
        return <path key={i} d={curve(l)} className={sel ? 'link selected' : 'link'} />;
      })}
      {cols.map((c, j) =>
        c.map((r, i) => {
          const sel = r.word === selectedWord;
          const dim = selectedWord ? !sel && !neighbour(j, i) : false;
          const match = matchKeys.has(`${r.promptId}|${r.word}`);
          return (
            <g
              key={r.word}
              transform={`translate(${x(j)},${ys[j][i]})`}
              className={'box' + (dim ? ' dim' : '') + (sel ? ' selected' : '') + (match ? ' match' : '')}
              onClick={(e) => {
                e.stopPropagation();
                onSelectWord(sel ? null : r.word);
              }}
            >
              <title>{`${r.word}\nrank ${r.rank}, p = ${r.probability.toFixed(4)}\ncluster: ${info.byWord.get(r.word)?.clusterLabel ?? '—'}`}</title>
              <rect width={COL_W} height={BOX_H} rx={3} fill="#fff" className="box-bg" />
              <rect width={Math.max(2, (COL_W * r.probability) / maxP)} height={BOX_H} rx={3} fill={info.color(r.word)} opacity={0.45} />
              <rect width={4} height={BOX_H} fill={info.color(r.word)} />
              <text x={8} y={13} className="box-word">{r.word}</text>
              <text x={COL_W - 4} y={13} textAnchor="end" className="box-p">
                {sortMode === 'rank' ? `#${r.rank}` : (r.probability * 100).toFixed(1) + '%'}
              </text>
            </g>
          );
        }),
      )}
    </svg>
  );
}

function curve(l: { x1: number; y1: number; x2: number; y2: number }) {
  const mx = (l.x1 + l.x2) / 2;
  return `M${l.x1},${l.y1} C${mx},${l.y1} ${mx},${l.y2} ${l.x2},${l.y2}`;
}
