import { useMemo, useState } from "react";
import { svgUrl } from "../api";
import { matchKeywordCells } from "../shared/tools";
import type { GeneratedImage, SelectionSummary } from "../shared/types";

interface Props {
  summary: SelectionSummary | null; // r20 + r21* + r22 + r23 data, composed from r19*
  images: GeneratedImage[];
  picked: string[]; // r24*
  setPicked: (k: string[]) => void;
  onClear: () => void;
  onOpen: (id: string) => void;
}

/** Views composed from a selection (r19*): keyword recommendation chart (r23), keyword × image matrix (r20),
 *  and parameter table (r22). Process 7 highlights matrix columns for keywords picked in its rows (r38 → r39 → r20_2). */
export default function SelectionPanel({ summary, images, picked, setPicked, onClear, onOpen }: Props) {
  const [rowPick, setRowPick] = useState<string[]>([]); // r38*

  const cells = useMemo(() => (summary ? matchKeywordCells(rowPick, summary) : []), [summary, rowPick]); // r39*
  const hlCols = new Set(cells.map((c) => c.imageId));
  const hlCells = new Set(cells.map((c) => `${c.keyword}\0${c.imageId}`));

  if (!summary || summary.imageIds.length === 0) {
    return (
      <div className="panel">
        <h2>Selection</h2>
        <div className="muted">Drag on the map (Select mode) or use “Select highlighted” to choose images. Keyword recommendations for the selection appear here.</div>
      </div>
    );
  }

  const imgById = new Map(images.map((i) => [i.id, i]));
  const togglePick = (k: string) => setPicked(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
  const kws = summary.keywords.slice(0, 15);
  const matrixKws = summary.keywords.slice(0, 20);

  return (
    <div className="panel">
      <h2>
        Selection <span className="muted">({summary.imageIds.length} images)</span>
        <button className="link" onClick={onClear}>
          clear
        </button>
      </h2>
      {(
        // r23 — keyword recommendation chart; clicking a bar is [human select] → r24*
        <div className="kwchart">
          <h3>Recommended keywords</h3>
          <div className="muted small">Share of selected images using each keyword (bar) vs. all images (tick). Click to pick for the next prompt.</div>
          {kws.map((k) => (
            <div key={k.keyword} className={`kwrow ${picked.includes(k.keyword) ? "on" : ""}`} onClick={() => togglePick(k.keyword)}>
              <span className="kw" title={k.keyword}>
                {k.keyword}
              </span>
              <span className="track">
                <span className="fill" style={{ width: `${k.inSelection * 100}%` }} />
                <span className="tick" style={{ left: `${k.overall * 100}%` }} />
              </span>
              <span className="num">{k.count}</span>
            </div>
          ))}
        </div>
      )}

      {(
        // r20 — keyword × image matrix (r21* rows); clicking a row is [human select] r38*
        <div className="matrix">
          <h3>Keyword × image</h3>
          <table>
            <thead>
              <tr>
                <th />
                {summary.imageIds.map((id) => (
                  <th key={id} className={hlCols.has(id) ? "hl" : ""}>
                    <img src={svgUrl(imgById.get(id)!.svg)} onClick={() => onOpen(id)} alt="" />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrixKws.map((k) => (
                <tr key={k.keyword}>
                  <td
                    className={`rowlabel ${rowPick.includes(k.keyword) ? "on" : ""}`}
                    onClick={() => setRowPick(rowPick.includes(k.keyword) ? rowPick.filter((x) => x !== k.keyword) : [...rowPick, k.keyword])}
                    title={k.keyword}
                  >
                    {k.keyword}
                  </td>
                  {summary.imageIds.map((id) => {
                    const has = summary.matrix.some((c) => c.keyword === k.keyword && c.imageId === id);
                    return (
                      <td key={id} className={hlCols.has(id) ? "hl" : ""}>
                        {has && <span className={`dot ${hlCells.has(`${k.keyword}\0${id}`) ? "on" : ""}`} />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="muted small">Click keywords to highlight images containing them.</div>
        </div>
      )}

      {(
        // r22 — parameters of the selected images
        <div className="ptable">
          <h3>Parameters</h3>
          <table>
            <thead>
              <tr>
                <th>prompt</th>
                <th>detail</th>
                <th>palette</th>
                <th>style</th>
                <th>relev.</th>
              </tr>
            </thead>
            <tbody>
              {summary.table.map((r) => (
                <tr key={r.imageId} onClick={() => onOpen(r.imageId)}>
                  <td>{r.prompt}</td>
                  <td>{r.detail}</td>
                  <td>{r.palette}</td>
                  <td>{r.style}</td>
                  <td>{r.relevance.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
