// P3: room + spoken request → automatic layout, then edited on the canvas.
import { useState, type Dispatch } from 'react';
import type { RoomRequest } from '../../shared/schemas';
import { api } from '../api';
import { activeWorkspace, type Action, type AppState } from '../store';
import { attributesToLayout } from '../tools';
import { RecordView, Status, VoicePanel } from './VoicePanel';

export function AutomaticPanel({ state, dispatch }: { state: AppState; dispatch: Dispatch<Action> }) {
  const ws = activeWorkspace(state);
  const [roomCommand, setRoomCommand] = useState<string | null>(null);
  const [roomRequest, setRoomRequest] = useState<RoomRequest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const generate = async (req: RoomRequest) => {
    setBusy('Generating layout…');
    setError(null);
    try {
      // P3 model_3 generate~: room + room_request → furniture_attributes*
      const attrs = await api.generateRoomLayout(ws.room, req);
      // P3 tool translate → automatic_layout
      dispatch({ type: 'setLayout', key: 'automaticLayout', layout: attributesToLayout(attrs, ws.room) });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const onCommand = async (text: string) => {
    setRoomCommand(text);
    setRoomRequest(null);
    setError(null);
    setBusy('Understanding request…');
    try {
      // P3 model_2 extract: room_command → room_request
      const req = await api.extractRoomRequest(text);
      setRoomRequest(req);
      await generate(req);
    } catch (e: any) {
      setError(e.message);
      setBusy(null);
    }
  };

  return (
    <div className="panel">
      <section>
        <h3>Furnish automatically</h3>
        <VoicePanel
          prompt="Describe the room you want"
          placeholder="e.g. a bedroom for two with a reading corner"
          busy={!!busy}
          onCommand={onCommand}
        />
        {roomCommand && <div className="transcript">“{roomCommand}”</div>}
        <RecordView title="Room request" record={roomRequest} />
        <Status busy={busy} error={error} />
        {roomRequest && !busy && (
          <div className="row">
            <button onClick={() => generate(roomRequest)}>↻ Regenerate layout</button>
          </div>
        )}
      </section>
      <section>
        <h3>Edit</h3>
        <p className="hint">Drag to move · <kbd>R</kbd> rotate · <kbd>Del</kbd> remove · shift-click to multi-select.</p>
        <p className="hint">{ws.automaticLayout.length} pieces in this layout.</p>
        {ws.automaticLayout.length > 0 && (
          <button className="danger" onClick={() => dispatch({ type: 'setLayout', key: 'automaticLayout', layout: [] })}>Clear layout</button>
        )}
      </section>
    </div>
  );
}
