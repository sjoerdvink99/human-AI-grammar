// P1 (voice placement at a location), P2 (catalog placement), P7 (spoken confirmation).
import { useState, type Dispatch } from 'react';
import type { FurnitureSpec, ObjectRequest } from '../../shared/schemas';
import { api } from '../api';
import { CATALOG } from '../catalog';
import { speak } from '../speech';
import { activeWorkspace, type Action, type AppState } from '../store';
import { confirmationText, placeAt } from '../tools';
import { FurnitureIcon } from './FurnitureShape';
import { RecordView, Status, VoicePanel } from './VoicePanel';

export function ManualPanel({ state, dispatch }: { state: AppState; dispatch: Dispatch<Action> }) {
  const ws = activeWorkspace(state);
  const [objectCommand, setObjectCommand] = useState<string | null>(null);
  const [objectRequest, setObjectRequest] = useState<ObjectRequest | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<FurnitureSpec[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const generate = async (req: ObjectRequest) => {
    if (!state.location) return;
    setBusy('Generating candidates…');
    setCandidates([]);
    try {
      // P1 model_3 generate~: manual_layout + object_request + location → object_candidates*
      setCandidates(await api.generateObjectCandidates(ws.room, ws.manualLayout, req, state.location));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const onCommand = async (text: string) => {
    setObjectCommand(text);
    setError(null);
    setObjectRequest(null);
    setCandidates([]);
    setBusy('Understanding request…');
    try {
      // P1 model_2 extract: object_command → object_request
      const req = await api.extractObjectRequest(text);
      setObjectRequest(req);
      // P7 tool translate → model_4 translate
      const conf = confirmationText(req);
      setConfirmation(conf);
      if (state.voiceFeedback) speak(conf);
      await generate(req);
    } catch (e: any) {
      setError(e.message);
      setBusy(null);
    }
  };

  // P1 human select (furniture_choice) → tool compose into manual_layout at location
  const choose = (spec: FurnitureSpec) => {
    if (!state.location) return;
    dispatch({ type: 'addItems', key: 'manualLayout', items: [placeAt(spec, state.location, ws.room)] });
    setCandidates([]);
    setObjectRequest(null);
    setObjectCommand(null);
    setConfirmation(null);
    dispatch({ type: 'setLocation', location: null });
  };

  return (
    <div className="panel">
      <section>
        <h3>Place by voice</h3>
        <ol className="steps">
          <li className={state.location ? 'done' : 'active'}>
            Click the floor to choose a spot{state.location && <> — <b>({state.location.x}, {state.location.y})</b></>}
          </li>
          <li className={state.location ? 'active' : ''}>Say what should go there</li>
          <li className={candidates.length ? 'active' : ''}>Pick one of the suggestions</li>
        </ol>
        <VoicePanel
          prompt="What should go here?"
          placeholder="e.g. a cozy green armchair"
          disabled={!state.location}
          busy={!!busy}
          onCommand={onCommand}
        />
        {objectCommand && <div className="transcript">“{objectCommand}”</div>}
        {confirmation && <div className="confirm">🔊 {confirmation}</div>}
        <RecordView title="Request" record={objectRequest} />
        <Status busy={busy} error={error} />
        {candidates.length > 0 && (
          <>
            <div className="gallery">
              {candidates.map((c, i) => (
                <button key={i} className="card" onClick={() => choose(c)} title="Place this one">
                  <FurnitureIcon spec={c} />
                  <div className="card-name">{c.name}</div>
                  <div className="card-meta">{c.width}×{c.depth} cm · {c.style}</div>
                </button>
              ))}
            </div>
            <div className="row">
              <button onClick={() => objectRequest && generate(objectRequest)} disabled={!!busy}>↻ Regenerate</button>
              <button onClick={() => setCandidates([])}>Dismiss</button>
            </div>
          </>
        )}
      </section>

      <section>
        <h3>Catalog</h3>
        <p className="hint">Click an item, then click the floor — or drag it onto the floor.</p>
        <div className="catalog">
          {CATALOG.map((c, i) => (
            <button
              key={i}
              className={`card small ${state.catalogChoice === c ? 'chosen' : ''}`}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-furniture', JSON.stringify(c))}
              onClick={() => dispatch({ type: 'setCatalogChoice', spec: state.catalogChoice === c ? null : c })}
              title={`${c.name} ${c.width}×${c.depth} cm`}
            >
              <FurnitureIcon spec={c} size={48} />
              <div className="card-name">{c.name}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
