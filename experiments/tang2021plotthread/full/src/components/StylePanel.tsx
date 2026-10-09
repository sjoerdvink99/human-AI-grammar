import type { StoryScript, StyleLayer, Relationship } from '../shared/types.ts';
import { charColor, type Tool } from './StorylineView.tsx';

export const ICONS = ['⭐', '❤️', '⚔️', '💀', '🔥', '⚓', '🌩️', '🏠', '💡', '❓', '🗝️', '🌙'];

export interface PlaceSettings {
  icon: string;
  iconSize: number;
  text: string;
  textSize: number;
  textColor: string;
  image: string | null;
  relKind: Relationship['kind'];
}

/** human modify (process 3): manual enhancement of refined_layout into final_storyline. */
export function StylePanel(props: {
  script: StoryScript;
  style: StyleLayer;
  setStyle: (f: (s: StyleLayer) => StyleLayer) => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  selectedChar: string | null;
  pendingRel: { a: string; t: number } | null;
  place: PlaceSettings;
  setPlace: (p: PlaceSettings) => void;
  selectedMark: string | null;
  onDeleteMark: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
}) {
  const { script, style, setStyle, selectedChar: sc, place, setPlace } = props;
  const ls = sc ? style.lineStyles[sc] ?? {} : {};
  const setLs = (patch: object) =>
    sc && setStyle((s) => ({ ...s, lineStyles: { ...s.lineStyles, [sc]: { ...s.lineStyles[sc], ...patch } } }));
  const name = (id: string) => script.characters.find((c) => c.id === id)?.name ?? id;
  const tb = (t: Tool, label: string) => (
    <button className={props.tool === t ? 'active' : ''} onClick={() => props.setTool(t)}>{label}</button>
  );
  return (
    <div className="panel style-panel">
      <h3>Style &amp; annotate</h3>
      <div className="toolgrid">
        {tb('line-style', '🖌 Line style')}
        {tb('relationship', '🔗 Relationship')}
        {tb('icon', '⭐ Icon')}
        {tb('image', '🖼 Image')}
        {tb('text', '✎ Text')}
        {tb('move', '✥ Move marks')}
      </div>

      {props.tool === 'line-style' && (
        <div className="sub">
          {!sc ? <p className="hint">Click a character line.</p> : (
            <>
              <b>{name(sc)}</b>
              <label className="row">Colour <input type="color" value={charColor(script, sc, style)} onChange={(e) => setLs({ color: e.target.value })} /></label>
              <label className="row">Width <input type="range" min={1} max={10} value={ls.width ?? 3} onChange={(e) => setLs({ width: Number(e.target.value) })} /></label>
              <label className="row">Stroke
                <select value={ls.dash ?? 'solid'} onChange={(e) => setLs({ dash: e.target.value })}>
                  <option value="solid">solid</option><option value="dashed">dashed</option><option value="dotted">dotted</option>
                </select>
              </label>
              <label className="row"><input type="checkbox" checked={!!ls.hidden} onChange={(e) => setLs({ hidden: e.target.checked })} /> Hide line</label>
            </>
          )}
        </div>
      )}

      {props.tool === 'relationship' && (
        <div className="sub">
          <label className="row">Kind
            <select value={place.relKind} onChange={(e) => setPlace({ ...place, relKind: e.target.value as Relationship['kind'] })}>
              <option value="twine">twine (intertwined lines)</option><option value="band">band (shaded link)</option>
            </select>
          </label>
          <p className="hint">{props.pendingRel ? `Now click the second line where the relationship ends (from ${name(props.pendingRel.a)} at t${props.pendingRel.t}).` : 'Click the first line where the relationship starts.'}</p>
          {style.relationships.map((r) => (
            <div key={r.id} className="listitem">
              <span>{r.kind}: {name(r.a)} – {name(r.b)} (t{r.t0}–t{r.t1})</span>
              <button onClick={() => setStyle((s) => ({ ...s, relationships: s.relationships.filter((x) => x.id !== r.id) }))}>✕</button>
            </div>
          ))}
        </div>
      )}

      {props.tool === 'icon' && (
        <div className="sub">
          <div className="icons">
            {ICONS.map((i) => <button key={i} className={place.icon === i ? 'active' : ''} onClick={() => setPlace({ ...place, icon: i })}>{i}</button>)}
          </div>
          <label className="row">Size <input type="range" min={10} max={60} value={place.iconSize} onChange={(e) => setPlace({ ...place, iconSize: Number(e.target.value) })} /></label>
          <p className="hint">Click the canvas to place.</p>
        </div>
      )}

      {props.tool === 'image' && (
        <div className="sub">
          <input type="file" accept="image/*" onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const r = new FileReader();
            r.onload = () => setPlace({ ...place, image: String(r.result) });
            r.readAsDataURL(f);
          }} />
          <p className="hint">{place.image ? 'Click the canvas to place the image.' : 'Choose an image file first.'}</p>
        </div>
      )}

      {props.tool === 'text' && (
        <div className="sub">
          <input type="text" value={place.text} placeholder="Annotation text" onChange={(e) => setPlace({ ...place, text: e.target.value })} />
          <label className="row">Size <input type="range" min={8} max={36} value={place.textSize} onChange={(e) => setPlace({ ...place, textSize: Number(e.target.value) })} /></label>
          <label className="row">Colour <input type="color" value={place.textColor} onChange={(e) => setPlace({ ...place, textColor: e.target.value })} /></label>
          <p className="hint">Click the canvas to place.</p>
        </div>
      )}

      {props.tool === 'move' && (
        <div className="sub">
          <p className="hint">Drag icons, images or text. Selected: {props.selectedMark ?? 'none'}</p>
          <button disabled={!props.selectedMark} onClick={props.onDeleteMark}>Delete selected mark</button>
        </div>
      )}

      <div className="sub">
        <label className="row">Background <input type="color" value={style.background} onChange={(e) => setStyle((s) => ({ ...s, background: e.target.value }))} /></label>
        <label className="row"><input type="checkbox" checked={style.showSceneBoxes} onChange={(e) => setStyle((s) => ({ ...s, showSceneBoxes: e.target.checked }))} /> Scene boxes</label>
      </div>
      <div className="row">
        <button onClick={props.onExportSvg}>Export SVG</button>
        <button onClick={props.onExportPng}>Export PNG</button>
      </div>
    </div>
  );
}
