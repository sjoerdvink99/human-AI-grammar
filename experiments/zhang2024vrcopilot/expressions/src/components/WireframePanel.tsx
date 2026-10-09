// P4 (generated wireframes), P5 (drawn + spoken wireframes, edited), P6 (wireframes → scaffolded furniture, loop back).
import { useState, type Dispatch } from 'react';
import { DENSITIES, ZONE_TYPES, type Density, type TypeRequest, type WireframeRequest, type ZoneType } from '../../shared/schemas';
import { api } from '../api';
import { activeWorkspace, type Action, type AppState } from '../store';
import { areaToZone, attributesToLayout, zoneSpecsToZones, zonesToConstraints } from '../tools';
import { ZONE_COLORS } from '../types';
import { RecordView, Status, VoicePanel } from './VoicePanel';

export function WireframePanel({ state, dispatch }: { state: AppState; dispatch: Dispatch<Action> }) {
  const ws = activeWorkspace(state);
  const [wireframeCommand, setWireframeCommand] = useState<string | null>(null);
  const [wireframeRequest, setWireframeRequest] = useState<WireframeRequest | null>(null);
  const [typeText, setTypeText] = useState<string | null>(null);
  const [typeRequest, setTypeRequest] = useState<TypeRequest | null>(null);
  const [density, setDensity] = useState<Density>('standard'); // conversion_request
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await f();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // P4: wireframe_speech → command → request → wireframe_attributes* → generated_wireframes* + generated_types*
  const onWireframeCommand = (text: string) =>
    run('Understanding request…', async () => {
      setWireframeCommand(text);
      setWireframeRequest(null);
      const req = await api.extractWireframeRequest(text);
      setWireframeRequest(req);
      setBusy('Generating zones…');
      const specs = await api.generateWireframes(ws.room, req);
      const drawn = ws.wireframes.filter((z) => z.source === 'drawn');
      dispatch({ type: 'setZones', zones: [...drawn, ...zoneSpecsToZones(specs)] });
    });

  // P5: drawn_area + type_speech → type_text → type_request → drawn_wireframe + drawn_type → composed into wireframes
  const onTypeCommand = (text: string) =>
    run('Recognising zone type…', async () => {
      if (!state.drawnArea) return;
      setTypeText(text);
      const req = await api.extractTypeRequest(text);
      setTypeRequest(req);
      dispatch({ type: 'addZone', zone: areaToZone(state.drawnArea, req) });
    });

  // P6: wireframes + conversion_request → furniture_constraints* → furniture_attributes* → scaffolded_layout
  const convert = () =>
    run('Generating furniture for each zone…', async () => {
      const constraints = zonesToConstraints(ws.wireframes, density, ws.room);
      const attrs = await api.generateZoneFurniture(constraints);
      dispatch({ type: 'commitScaffold', layout: attributesToLayout(attrs, ws.room) });
      dispatch({ type: 'setWireStage', stage: 'furniture' });
    });

  const stage = state.wireStage;

  return (
    <div className="panel">
      <div className="stage-tabs">
        <button className={stage === 'zones' ? 'on' : ''} onClick={() => dispatch({ type: 'setWireStage', stage: 'zones' })}>1 · Zones</button>
        <button className={stage === 'furniture' ? 'on' : ''} disabled={!ws.scaffoldedLayout.length && !ws.scaffoldHistory.length}
          onClick={() => dispatch({ type: 'setWireStage', stage: 'furniture' })}>2 · Furniture</button>
      </div>

      {stage === 'zones' ? (
        <>
          <section>
            <h3>Generate zones</h3>
            <VoicePanel prompt="How should the room be divided?" placeholder="e.g. sleeping area by the window and a small desk corner"
              busy={!!busy} onCommand={onWireframeCommand} />
            {wireframeCommand && <div className="transcript">“{wireframeCommand}”</div>}
            <RecordView title="Wireframe request" record={wireframeRequest} />
          </section>

          <section>
            <h3>Draw a zone</h3>
            <p className="hint">Drag a rectangle on the floor, then say what it is for.</p>
            <VoicePanel prompt={state.drawnArea ? 'What is this area for?' : 'Draw an area first'} placeholder="e.g. this is a reading nook"
              disabled={!state.drawnArea} busy={!!busy} onCommand={onTypeCommand} />
            {typeText && <div className="transcript">“{typeText}”</div>}
            <RecordView title="Type request" record={typeRequest} />
          </section>

          <Status busy={busy} error={error} />

          <section>
            <h3>Zones ({ws.wireframes.length})</h3>
            <p className="hint">Drag to move, drag the corner handle to resize. Dashed = drawn by you.</p>
            <ul className="zones">
              {ws.wireframes.map((z) => (
                <li key={z.id} className={state.selectedZoneId === z.id ? 'sel' : ''} onClick={() => dispatch({ type: 'selectZone', id: z.id })}>
                  <span className="swatch" style={{ background: ZONE_COLORS[z.type] }} />
                  <input value={z.label} onChange={(e) => dispatch({ type: 'updateZone', id: z.id, patch: { label: e.target.value } })} />
                  <select value={z.type} onChange={(e) => dispatch({ type: 'updateZone', id: z.id, patch: { type: e.target.value as ZoneType } })}>
                    {ZONE_TYPES.map((t) => <option key={t}>{t}</option>)}
                  </select>
                  <button className="x" onClick={(e) => { e.stopPropagation(); dispatch({ type: 'removeZone', id: z.id }); }}>×</button>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3>Convert to furniture</h3>
            <div className="seg">
              {DENSITIES.map((d) => (
                <button key={d} className={density === d ? 'on' : ''} onClick={() => setDensity(d)}>{d}</button>
              ))}
            </div>
            <button className="primary" disabled={!ws.wireframes.length || !!busy} onClick={convert}>Convert zones → furniture</button>
          </section>
        </>
      ) : (
        <>
          <section>
            <h3>Scaffolded layout</h3>
            <p className="hint">Furniture generated inside your zones. Drag, <kbd>R</kbd> rotate, <kbd>Del</kbd> remove.</p>
            <Status busy={busy} error={error} />
            <div className="row">
              <button onClick={() => dispatch({ type: 'setWireStage', stage: 'zones' })}>← Back to wireframes</button>
              <button disabled={!!busy || !ws.wireframes.length} onClick={convert}>↻ Regenerate ({density})</button>
            </div>
          </section>
          {ws.scaffoldHistory.length > 0 && (
            <section>
              <h3>Earlier rounds</h3>
              <ul className="history">
                {ws.scaffoldHistory.map((h, i) => (
                  <li key={h.at}>
                    Round {i + 1} · {h.layout.length} pieces · {new Date(h.at).toLocaleTimeString()}
                    <button onClick={() => dispatch({ type: 'restoreScaffold', index: i })}>Restore</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
