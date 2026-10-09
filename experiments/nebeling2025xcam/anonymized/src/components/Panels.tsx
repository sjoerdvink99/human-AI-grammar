import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bookmark, BookmarkQuery, BookmarkScore, BookmarkSelection, ContourSet, Reading, ReadingSelection, Terrain, ViewSpec } from '../design/types';
import { translateBookmark, translateContours, drawLegend } from '../render/render';
import { executeCompose, executeFilter } from '../tools/tool1';

// ───────────────────────── P6: r12* shown as bars; tool_1 select runs on button press.
export function ReadingsPanel({ terrain, readings, last, onSelect }: { terrain: Terrain; readings: Reading[]; last: ReadingSelection | null; onSelect: (c: 'max' | 'min') => void }) {
  const max = Math.max(...readings.map((r) => r.value), 1);
  const name = (id: string) => terrain.sites.find((s) => s.id === id)?.name ?? id;
  return (
    <div className="form">
      <div className="bars">
        {readings.map((r) => (
          <div key={r.siteId} className={`bar-row ${last?.siteId === r.siteId ? 'sel' : ''}`}>
            <span className="bar-label">{name(r.siteId)}</span>
            <span className="bar" style={{ width: `${(r.value / max) * 100}%` }} />
            <span className="bar-val">{r.value}</span>
          </div>
        ))}
      </div>
      <div className="row">
        <button onClick={() => onSelect('max')}>Focus highest reading</button>
        <button onClick={() => onSelect('min')}>Focus lowest</button>
      </div>
      {last && (
        <div className="trace small">
          <span className="tag">r13</span> {name(last.siteId)} — {last.criterion} = {last.value} cm
        </div>
      )}
    </div>
  );
}

// ───────────────────────── P7: assign → select → modify → select → translate (main view).
export function RecommendPanel({
  terrain,
  bookmarks,
  scores,
  r17,
  onRun,
}: {
  terrain: Terrain;
  bookmarks: Bookmark[];
  scores: BookmarkScore[] | null;
  r17: BookmarkSelection | null;
  onRun: () => void;
}) {
  const maxScore = scores ? Math.max(...scores.map((s) => s.score), 1) : 1;
  const name = (id: string) => bookmarks.find((b) => b.id === id)?.name ?? id;
  return (
    <div className="form">
      <p className="small muted">Scores every saved view by how many weighted features of interest it shows (and how centrally), refines the best one, and shows it in the map.</p>
      <button className="primary" onClick={onRun}>Recommend a view</button>
      {scores && (
        <>
          <div className="small"><span className="tag">r16</span> scores</div>
          <div className="bars">
            {scores.map((s) => (
              <div key={s.bookmarkId} className={`bar-row ${r17?.bookmarkId === s.bookmarkId ? 'sel' : ''}`}>
                <span className="bar-label">{name(s.bookmarkId).replace(' (refined)', '')}</span>
                <span className="bar" style={{ width: `${(s.score / maxScore) * 100}%` }} />
                <span className="bar-val">{s.score.toFixed(1)}</span>
              </div>
            ))}
          </div>
          {r17 && (
            <div className="trace small">
              <span className="tag">r17</span> {name(r17.bookmarkId)} — {r17.reason}. Covers {scores.find((s) => s.bookmarkId === r17.bookmarkId)?.covered.length ?? 0} of {terrain.sites.length} sites.
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ───────────────────────── P8 + P9: gallery (human select r19), query (r21 → tool_1 select r18_2), preview r20.
function Thumb({ terrain, bookmark, style, w, h }: { terrain: Terrain; bookmark: Bookmark; style: ViewSpec; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) translateBookmark(ref.current, terrain, bookmark, { ...style, showSites: w > 200 ? style.showSites : false });
  }, [terrain, bookmark, style, w]);
  return <canvas ref={ref} width={w} height={h} />;
}

export function BookmarkPanel({
  terrain,
  bookmarks,
  style,
  selected,
  onHumanSelect,
  onQuery,
}: {
  terrain: Terrain;
  bookmarks: Bookmark[];
  style: ViewSpec;
  selected: (BookmarkSelection & { by: 'P7' | 'P8' | 'P9' }) | null;
  onHumanSelect: (r19: BookmarkSelection) => void;
  onQuery: (r21: BookmarkQuery) => boolean;
}) {
  const [r21, setR21] = useState<BookmarkQuery>({ text: '', mustContainSiteId: '', minZoom: 0 });
  const [miss, setMiss] = useState(false);
  const sel = bookmarks.find((b) => b.id === selected?.bookmarkId) ?? null;
  // A stable style object for thumbnails so they re-render only when colouring changes.
  const thumbStyle = useMemo(
    () => style,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [style.colormap, style.hillshade, style.exaggeration, style.showSites],
  );
  const update = (q: BookmarkQuery) => {
    setR21(q);
    const empty = !q.text.trim() && !q.mustContainSiteId && !q.minZoom;
    setMiss(empty ? false : !onQuery(q));
  };
  return (
    <div className="form">
      <div className="gallery">
        {bookmarks.map((b) => (
          <button key={b.id} className={`thumb ${selected?.bookmarkId === b.id ? 'sel' : ''}`} onClick={() => onHumanSelect({ bookmarkId: b.id, reason: 'picked in gallery' })} title={b.name}>
            <Thumb terrain={terrain} bookmark={b} style={thumbStyle} w={112} h={84} />
            <span>{b.name}{b.score !== undefined ? ` · ${b.score.toFixed(1)}` : ''}</span>
          </button>
        ))}
      </div>
      <fieldset>
        <legend>Find a view</legend>
        <input placeholder="name contains…" value={r21.text} onChange={(e) => update({ ...r21, text: e.target.value })} />
        <div className="row">
          <select value={r21.mustContainSiteId} onChange={(e) => update({ ...r21, mustContainSiteId: e.target.value })}>
            <option value="">any site</option>
            {terrain.sites.map((s) => (
              <option key={s.id} value={s.id}>shows {s.name}</option>
            ))}
          </select>
          <select value={r21.minZoom} onChange={(e) => update({ ...r21, minZoom: parseFloat(e.target.value) })}>
            <option value={0}>any zoom</option>
            <option value={2}>zoom ≥ 2</option>
            <option value={3}>zoom ≥ 3</option>
          </select>
        </div>
      </fieldset>
      {miss && <div className="error small">No saved view matches.</div>}
      {sel && selected && (
        <div className="preview">
          <Thumb terrain={terrain} bookmark={sel} style={style} w={300} h={225} />
          <div className="trace small">
            <span className="tag">{selected.by === 'P8' ? 'r19' : 'r18'}</span> {sel.name} — {selected.reason} ({selected.by})
          </div>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── P11: extract r24 → translate r25.
export function ContourPanel({ terrain, interval, setInterval, contours, view }: { terrain: Terrain; interval: number; setInterval: (n: number) => void; contours: ContourSet; view: ViewSpec }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) translateContours(ref.current, terrain, contours, view);
  }, [terrain, contours, view]);
  return (
    <div className="form">
      <canvas ref={ref} width={300} height={225} className="framed" />
      <label className="row small">
        Interval
        <select value={interval} onChange={(e) => setInterval(parseInt(e.target.value, 10))}>
          {[50, 100, 200, 250, 500].map((v) => (
            <option key={v} value={v}>{v} m</option>
          ))}
        </select>
        <span className="muted">{contours.levels.length} levels · {contours.segments.length} segments</span>
      </label>
    </div>
  );
}

// ───────────────────────── P10: r4 → execute r22 → execute r23.
export function ExportPanel({ getCanvas, terrain, spec }: { getCanvas: () => HTMLCanvasElement | null; terrain: Terrain; spec: ViewSpec }) {
  const [r22, setR22] = useState<string | null>(null);
  const [r23, setR23] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = () => {
    const src = getCanvas();
    if (!src) return;
    setBusy(true);
    setTimeout(() => {
      const filtered = executeFilter(src);
      setR22(filtered.toDataURL('image/png'));
      const composed = executeCompose(filtered, terrain, spec, drawLegend(spec.colormap));
      setR23(composed.toDataURL('image/png'));
      setBusy(false);
    }, 10);
  };
  return (
    <div className="form">
      <button className="primary" onClick={run} disabled={busy}>{busy ? 'Rendering…' : 'Export current view'}</button>
      {r22 && r23 && (
        <div className="export-steps">
          <figure>
            <img src={r22} alt="filtered" />
            <figcaption><span className="tag">r22</span> print filter</figcaption>
          </figure>
          <figure>
            <img src={r23} alt="composed" />
            <figcaption><span className="tag">r23</span> composed map</figcaption>
          </figure>
          <a className="button" href={r23} download="system-x-map.png">Download PNG</a>
        </div>
      )}
    </div>
  );
}
