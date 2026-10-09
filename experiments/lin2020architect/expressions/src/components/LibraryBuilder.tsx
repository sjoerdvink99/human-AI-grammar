// Process 4 — library builder.
// poly_assets* -> [human_1 select] selected_assets* -> [human_1 assign] asset_categories* -> [human_1 specify] theme
// -> [tool_4 compose] sandbox_scene + custom_proxy_library*
import { useMemo, useState } from 'react';
import { OBJECT_CLASSES, type ObjectClass } from '../../shared/types.ts';
import { POLY_ASSETS } from '../assets/poly.ts';
import { svgDataUrl } from '../assets/svg.ts';
import type { AppState } from '../state.ts';
import { composeLibrary, type CustomLibrary } from '../tools/compose.ts';
import { renderSampleRoom } from '../tools/sampleRoom.ts';
import { SceneView, type SpriteSpec } from './SceneView.tsx';
import { ProxyCard } from './placement.tsx';

export function LibraryBuilder({ app }: { app: AppState }) {
  const [selected, setSelected] = useState<string[]>([]); // selected_assets_1
  const [categories, setCategories] = useState<Record<string, ObjectClass | ''>>({}); // asset_categories_1
  const [theme, setTheme] = useState(''); // theme_1
  const [result, setResult] = useState<CustomLibrary | null>(app.customLibraries[0] ?? null);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const missing = selected.filter((id) => !categories[id]);
  const canCompose = selected.length > 0 && missing.length === 0 && theme.trim().length > 0;

  const compose = () => {
    try {
      const assets = selected.map((id) => POLY_ASSETS.find((a) => a.id === id)!);
      const lib = composeLibrary(assets, selected.map((id) => categories[id] as ObjectClass), theme); // tool_4 compose
      app.saveCustomLibrary(lib);
      setResult(lib);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const backdrop = useMemo(() => (result ? renderSampleRoom(result.sandbox.palette) : null), [result]);
  const sprites: SpriteSpec[] = result
    ? result.sandbox.scene.placements.flatMap((p) => {
        const asset = result.assets.find((a) => a.id === p.assetId);
        return asset ? [{ key: p.uid, asset, x: p.x, y: p.y, scale: p.scale, rotation: p.rotation }] : [];
      })
    : [];

  return (
    <div className="builder">
      <section className="panel">
        <h3>1 · Pick low-poly assets <span className="muted small">({selected.length} selected)</span></h3>
        <div className="asset-grid">
          {POLY_ASSETS.map((a) => (
            <button key={a.id} className={`asset ${selected.includes(a.id) ? 'selected' : ''}`} onClick={() => toggle(a.id)}>
              <img src={svgDataUrl(a.svg)} alt="" />
              <span>{a.name}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="builder-cols">
        <section className="panel">
          <h3>2 · Categorise</h3>
          <p className="muted small">Choose which kind of physical object each asset can stand in for.</p>
          {selected.length === 0 && <p className="muted">Select assets above.</p>}
          <ul className="cat-list">
            {selected.map((id) => {
              const a = POLY_ASSETS.find((x) => x.id === id)!;
              return (
                <li key={id}>
                  <img src={svgDataUrl(a.svg)} alt="" />
                  <span>{a.name}</span>
                  <select value={categories[id] ?? ''} onChange={(e) => setCategories((c) => ({ ...c, [id]: e.target.value as ObjectClass }))}>
                    <option value="">— category —</option>
                    {OBJECT_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </li>
              );
            })}
          </ul>
          <h3>3 · Theme</h3>
          <input className="text" placeholder="e.g. Haunted space station" value={theme} onChange={(e) => setTheme(e.target.value)} />
          <div className="btn-row">
            <button className="primary" disabled={!canCompose} onClick={compose}>Compose library</button>
            {!canCompose && selected.length > 0 && (
              <span className="muted small">{missing.length ? `${missing.length} asset(s) need a category` : 'Enter a theme'}</span>
            )}
          </div>
          {error && <p className="error">{error}</p>}
        </section>
        <section className="panel">
          <h3>Sandbox scene {result && <>· <i>{result.name}</i></>}</h3>
          {result && backdrop ? (
            <>
              <SceneView frame={backdrop} width={640} height={480} sprites={sprites} />
              <div className="card-grid">
                {result.assets.map((a) => <ProxyCard key={a.id} asset={a} note={`fits ${a.fits.join(', ')}`} />)}
              </div>
              <div className="btn-row">
                <button className="primary" disabled={app.activeLibraryId === result.id} onClick={() => app.setActiveLibraryId(result.id)}>
                  {app.activeLibraryId === result.id ? 'Active proxy library' : 'Use as proxy library'}
                </button>
              </div>
            </>
          ) : (
            <p className="muted">Compose a library to preview it in a sandbox room.</p>
          )}
          {app.customLibraries.length > 0 && (
            <>
              <h4>Saved libraries</h4>
              <ul className="saved">
                {app.customLibraries.map((l) => (
                  <li key={l.id}>
                    <button className="link" onClick={() => setResult(l)}>{l.name}</button>
                    <span className="muted small"> {l.assets.length} assets</span>
                    <button className="link danger" onClick={() => { app.deleteCustomLibrary(l.id); if (result?.id === l.id) setResult(null); }}>delete</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
