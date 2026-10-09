// (set_view: artifact visual) — words × prompts membership matrix.
// Process 2: [human specify] sort_mode, [human select] selected_word, [tool_1 modify] -> set_view_2.
import { useState } from "react";
import type { SortMode } from "../types";
import { clusterColor, type SetViewData } from "../lib/views";

interface Props {
  data: SetViewData;
  sortMode: SortMode;
  onSortMode: (m: SortMode) => void;
  selectedWord: string | null;
  onSelectWord: (w: string | null) => void;
  matchedWords: Set<string>;
  templateIndex: (t: string) => number;
}

const SORTS: SortMode[] = ["frequency", "probability", "alphabetical", "cluster"];

export function SetView({ data, sortMode, onSortMode, selectedWord, onSelectWord, matchedWords, templateIndex }: Props) {
  const [showAll, setShowAll] = useState(false);
  const LIMIT = 40;
  const words = showAll ? data.words : data.words.slice(0, LIMIT);
  const n = data.prompts.length;
  const col = Math.max(14, Math.min(26, Math.floor(460 / Math.max(n, 1))));
  const row = 18;
  const wordW = 110,
    barW = 60,
    head = 120;
  const x0 = wordW + barW + 10;
  const W = x0 + n * col + 8;
  const H = head + words.length * row + 4;
  const maxTotal = Math.max(...data.words.map((w) => w.total), 1e-9);
  const selected = selectedWord ? data.words.find((w) => w.word === selectedWord) : undefined;
  const searching = matchedWords.size > 0;

  return (
    <div>
      <div className="toolbar">
        <span>Sort words by</span>
        <div className="segmented">
          {SORTS.map((s) => (
            <button key={s} className={s === sortMode ? "active" : ""} onClick={() => onSortMode(s)}>
              {s}
            </button>
          ))}
        </div>
        <span className="muted">{data.words.length} distinct words</span>
      </div>
      {n === 0 ? (
        <p className="empty">No predictions left after filtering.</p>
      ) : (
        <div className="scroll-y">
          <svg width={W} height={H} className="setview">
            {data.prompts.map((p, j) => {
              const inSel = selected?.byPrompt.has(p.id);
              return (
                <g key={p.id}>
                  {inSel && <rect x={x0 + j * col} y={head} width={col} height={words.length * row} className="col-hl" />}
                  <rect x={x0 + j * col + 2} y={head - 8} width={col - 4} height={5} fill={clusterColor(p.cluster)} />
                  <text transform={`translate(${x0 + j * col + col / 2},${head - 12}) rotate(-60)`} className={inSel ? "hl" : ""}>
                    <title>{p.text}</title>T{templateIndex(p.template) + 1} · {p.value || "—"}
                  </text>
                </g>
              );
            })}
            {words.map((w, i) => {
              const y = head + i * row;
              const isSel = w.word === selectedWord;
              const dim = searching && !matchedWords.has(w.word);
              return (
                <g key={w.word} className={`word-row ${isSel ? "selected" : ""}`} opacity={dim ? 0.3 : 1} onClick={() => onSelectWord(isSel ? null : w.word)}>
                  <rect x={0} y={y} width={W} height={row} className="row-bg" />
                  <text x={wordW - 6} y={y + row / 2} textAnchor="end" dominantBaseline="middle" className={matchedWords.has(w.word) ? "match" : ""}>
                    {w.word}
                  </text>
                  <rect x={wordW} y={y + 4} width={(barW * w.total) / maxTotal} height={row - 8} fill={clusterColor(w.dominantCluster)} opacity={0.7}>
                    <title>{`${w.word}: in ${w.count} prompt(s), total probability ${w.total.toFixed(2)}`}</title>
                  </rect>
                  {data.prompts.map((p, j) => {
                    const c = w.byPrompt.get(p.id);
                    if (!c) return null;
                    return (
                      <circle key={p.id} cx={x0 + j * col + col / 2} cy={y + row / 2} r={2 + 6 * Math.sqrt(c.probability)} fill={clusterColor(p.cluster)}>
                        <title>{`${p.text}\n${w.word}: p=${c.probability.toFixed(3)}, rank ${c.rank}`}</title>
                      </circle>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>
      )}
      {data.words.length > LIMIT && (
        <button className="small" onClick={() => setShowAll(!showAll)}>
          {showAll ? `Show top ${LIMIT}` : `Show all ${data.words.length} words`}
        </button>
      )}
      {selected && (
        <div className="selection-detail">
          <b>{selected.word}</b> is predicted for {selected.count} of {n} prompts:
          <ul>
            {data.prompts
              .filter((p) => selected.byPrompt.has(p.id))
              .map((p) => (
                <li key={p.id}>
                  <span className="swatch" style={{ background: clusterColor(p.cluster) }} /> {p.text.replace("[BLANK]", `[${selected.word}]`)} — p=
                  {selected.byPrompt.get(p.id)!.probability.toFixed(3)} (rank {selected.byPrompt.get(p.id)!.rank})
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}
