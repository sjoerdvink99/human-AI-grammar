// Process 4.
//  r14 catalog -> [human_1 select] r15 picks -> [human_1 assign] r16 zones -> [human_1 specify] r17 brief
//  -> [tool_4 compose] r18 layout + r19 sprites
import { useEffect, useMemo, useState } from 'react';
import type { Asset, Category, Layout, Style, Zone } from '../types';
import { STYLES, ZONES } from '../types';
import { CATALOG, svgUrl } from '../catalog';
import { compose, type ComposeResult } from '../tools/runtime';
import { renderRoom } from '../tools/render';

const ZONE_GUESS: Record<Category, Zone> = {
  bed: 'sleeping', wardrobe: 'storage', shelf: 'storage', sofa: 'seating', armchair: 'seating', 'coffee-table': 'seating',
  rug: 'seating', 'dining-table': 'dining', chair: 'dining', desk: 'work', plant: 'decor', lamp: 'decor',
};

interface Pick { key: string; asset: Asset; zone: Zone }

export default function Composer({ onOpen }: { onOpen: (r: { layout: Layout; assets: Asset[] }) => void }) {
  const [filter, setFilter] = useState<Style | 'all'>('all');
  const [picks, setPicks] = useState<Pick[]>([]); // r15 + r16
  const [brief, setBrief] = useState('A 5 x 4 m studio. Bed against the north wall, desk on the west wall.'); // r17
  const [result, setResult] = useState<ComposeResult | null>(null); // r18 + r19
  const [preview, setPreview] = useState('');

  const gallery = useMemo(() => CATALOG.filter((a) => filter === 'all' || a.style === filter), [filter]); // r14

  useEffect(() => {
    if (!result) return;
    renderRoom(result.layout, result.assets).then(setPreview);
  }, [result]);

  const add = (asset: Asset) => setPicks((p) => [...p, { key: `${asset.id}-${Date.now()}`, asset, zone: ZONE_GUESS[asset.category] }]);
  const count = (id: string) => picks.filter((p) => p.asset.id === id).length;

  return (
    <div className="composer">
      <section>
        <div className="toolbar">
          <h2>Catalog</h2>
          <select value={filter} onChange={(e) => setFilter(e.target.value as Style | 'all')}>
            <option value="all">All styles</option>
            {STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <span className="hint">Click to add a piece (click again to add another).</span>
        </div>
        <div className="gallery big">
          {gallery.map((a) => (
            <button key={a.id} className={`card ${count(a.id) ? 'on' : ''}`} onClick={() => add(a)}>
              <img src={svgUrl(a.svg)} alt={a.name} />
              <span>{a.name}</span>
              <small>{a.style} · {a.width}×{a.depth}</small>
              {count(a.id) > 0 && <b className="badge">{count(a.id)}</b>}
            </button>
          ))}
        </div>
      </section>
      <aside>
        <div className="panel">
          <h2>Picks ({picks.length})</h2>
          {!picks.length && <p className="muted">Select pieces from the catalog.</p>}
          <ul className="picks">
            {picks.map((p) => (
              <li key={p.key}>
                <img src={svgUrl(p.asset.svg)} alt="" />
                <span>{p.asset.name}</span>
                <select value={p.zone} onChange={(e) => setPicks((ps) => ps.map((q) => (q.key === p.key ? { ...q, zone: e.target.value as Zone } : q)))}>
                  {ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
                </select>
                <button className="x" onClick={() => setPicks((ps) => ps.filter((q) => q.key !== p.key))}>×</button>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h2>Brief</h2>
          <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={4}
            placeholder="Room size (e.g. 5 x 4 m) and which wall each zone or piece goes on (north/south/east/west)." />
          <button className="primary" disabled={!picks.length}
            onClick={() => setResult(compose(picks.map((p) => p.asset), picks.map((p) => p.zone), brief))}>
            Compose room
          </button>
        </div>
        {result && (
          <div className="panel">
            <h2>Composed room</h2>
            {preview && <img className="preview" src={preview} alt="composed room" />}
            <ul className="notes">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            <button className="primary" onClick={() => onOpen({ layout: result.layout, assets: result.assets })}>Open in planner</button>
          </div>
        )}
      </aside>
    </div>
  );
}
