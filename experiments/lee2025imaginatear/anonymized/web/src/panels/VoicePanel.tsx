// Processes 8–14: spoken commands. model_7 assigns the intent; the "let me choose" toggle selects the
// human-in-the-loop variant (P9 / P12 / P14) over the automatic one (P8 / P11 / P13). P10 always offers choices.
import { useEffect, useState } from 'react';
import { api, type FlowView, type FullState } from '../api';
import { VoiceInput } from '../VoiceInput';
import type { Ghost } from '../SceneView';
import type { EditOp, SceneGraph } from '../../../server/types';

const PROCESS_NAME: Record<string, string> = {
  P8: 'Add a new object (automatic)',
  P9: 'Add a new object (you choose)',
  P10: 'Move an object (you choose)',
  P11: 'Modify an object (automatic)',
  P12: 'Modify an object (you choose)',
  P13: 'Act on matching objects (automatic)',
  P14: 'Act on one object (you choose)',
};

function editGhost(g: SceneGraph, e: EditOp, index: number): Ghost | null {
  const o = g.objects.find((x) => x.id === e.objectId);
  if (!o) return null;
  return {
    index,
    position: [o.position[0] + e.translate[0], o.position[2] + e.translate[2]],
    elevation: Math.max(0, o.position[1] + e.translate[1]),
    yawDeg: o.yawDeg + e.rotateDeg,
    scale: o.scale * e.scaleFactor,
    size: o.size,
    asset: o.asset,
  };
}

export function VoicePanel({
  st, refresh, setGhosts, setHighlight,
}: { st: FullState; refresh: () => void; setGhosts: (g: Ghost[]) => void; setHighlight: (ids: string[] | undefined) => void }) {
  const [transcript, setTranscript] = useState('');
  const [choose, setChoose] = useState(false);
  const [flow, setFlow] = useState<FlowView | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!flow || flow.status !== 'running') return;
    const t = setInterval(async () => {
      const f = await api.flow(flow.id);
      setFlow(f);
      if (f.status !== 'running') refresh();
    }, 1200);
    return () => clearInterval(t);
  }, [flow?.id, flow?.status]);

  // overlays in the 3D view for options waiting for a human choice
  useEffect(() => {
    const g = st.graph;
    if (!flow || flow.status !== 'awaiting' || !g) {
      setGhosts([]);
      setHighlight(undefined);
      return;
    }
    if (flow.awaiting === 'placement') {
      const size = flow.chosenAsset?.dimensions ?? flow.matchedObject?.size ?? [0.5, 0.5, 0.5];
      setGhosts(flow.placements!.map((p, i) => ({ index: i, position: p.position, elevation: p.elevation, yawDeg: p.yawDeg, scale: p.scale, size, asset: flow.chosenAsset ?? flow.matchedObject?.asset })));
      setHighlight(flow.matchedObject ? [flow.matchedObject.id] : undefined);
    } else if (flow.awaiting === 'edit') {
      setGhosts(flow.edits!.map((e, i) => editGhost(g, e, i)).filter((x): x is Ghost => !!x));
      setHighlight(flow.edits!.map((e) => e.objectId));
    } else if (flow.awaiting === 'selection') {
      setGhosts([]);
      setHighlight(flow.selections!.map((s) => s.objectId));
    } else {
      setGhosts([]);
      setHighlight(undefined);
    }
  }, [flow, st.graph?.version]);

  const run = async () => {
    setErr('');
    try {
      setFlow(await api.command(transcript, choose));
    } catch (e) {
      setErr(String((e as Error).message));
    }
  };
  const pick = async (i: number) => {
    try {
      const f = await api.choose(flow!.id, i);
      setFlow({ ...f });
      refresh();
    } catch (e) {
      setErr(String((e as Error).message));
    }
  };

  const busy = flow?.status === 'running';
  return (
    <div className="panel">
      <h3>P8–P14 · Speak a command</h3>
      <p className="muted">e.g. “add a tall green floor lamp next to the sofa”, “move the armchair to the window”, “make the coffee table bigger”, “remove all chairs”.</p>
      <VoiceInput transcript={transcript} onTranscript={setTranscript} disabled={busy || !st.graph} />
      <div className="row">
        <label className="toggle">
          <input type="checkbox" checked={choose} onChange={(e) => setChoose(e.target.checked)} /> Let me choose between options
        </label>
        <button className="primary" onClick={run} disabled={!transcript || busy || !st.graph}>Run</button>
      </div>
      {err && <div className="error">{err}</div>}

      {flow && (
        <div className="flow">
          <div className="flowhead">
            <span className="badge">{flow.process}</span> {PROCESS_NAME[flow.process] ?? 'interpreting…'}
            <span className={`status ${flow.status}`}>{flow.status}{flow.awaiting ? ` · choose ${flow.awaiting}` : ''}</span>
          </div>
          <ol className="steps">
            {flow.steps.map((s, i) => (
              <li key={i} className={s.status}>
                <b>{s.id}</b> {s.detail}
              </li>
            ))}
          </ol>
          {flow.error && <div className="error">{flow.error}</div>}
          {flow.record && (
            <details>
              <summary>Command record (model_7 assign)</summary>
              <pre>{JSON.stringify(flow.record, null, 1)}</pre>
            </details>
          )}
          {flow.prompt && (
            <details>
              <summary>Expanded prompt (r27)</summary>
              <p>{flow.prompt}</p>
            </details>
          )}
          {flow.images && (
            <div className="gen">
              {flow.images.map((im, i) => (
                <div key={i} className={`gencard ${flow.awaiting === 'asset' ? 'pickable' : ''} ${flow.chosenAsset?.id === flow.assets?.[i]?.id ? 'chosen' : ''}`}>
                  <div className="genimgs">
                    <img src={im.pngUrl} title="generated image (r28/r32)" />
                    {flow.foregrounds?.[i] && <img className="checker" src={flow.foregrounds[i].pngUrl} title="foreground (r29/r33)" />}
                  </div>
                  {flow.assets?.[i] && (
                    <div className="small">
                      <b>{flow.assets[i].name}</b> · {flow.assets[i].dimensions.map((d) => d.toFixed(2)).join('×')} m · {flow.assets[i].parts.length} parts
                    </div>
                  )}
                  {flow.awaiting === 'asset' && <button onClick={() => pick(i)}>Use this one</button>}
                </div>
              ))}
            </div>
          )}
          {flow.matchedObject && <div className="small">Matched object (r41): <b>{flow.matchedObject.id}</b></div>}
          {flow.placements && (flow.awaiting === 'placement' || flow.process === 'P8') && (
            <ul className="options">
              {flow.placements.map((p, i) => (
                <li key={i}>
                  <b>Option {i + 1}</b> at ({p.position[0].toFixed(2)}, {p.position[1].toFixed(2)}), {p.yawDeg.toFixed(0)}° {p.anchorObjectId && `· ${p.anchorObjectId}`}
                  <div className="muted">{p.rationale}</div>
                  {flow.awaiting === 'placement' && <button onClick={() => pick(i)}>Place here</button>}
                </li>
              ))}
            </ul>
          )}
          {flow.edits && (
            <ul className="options">
              {flow.edits.map((e, i) => (
                <li key={i}>
                  <b>{flow.edits!.length > 1 ? `Option ${i + 1}: ` : ''}{e.objectId}</b> move ({e.translate.map((v) => v.toFixed(2)).join(', ')}), rotate {e.rotateDeg.toFixed(0)}°, scale ×{e.scaleFactor.toFixed(2)} {e.color && <span className="swatch" style={{ background: e.color }} />}
                  <div className="muted">{e.rationale}</div>
                  {flow.awaiting === 'edit' && <button onClick={() => pick(i)}>Apply this</button>}
                </li>
              ))}
            </ul>
          )}
          {flow.selections && (
            <ul className="options">
              {flow.selections.map((s, i) => (
                <li key={i}>
                  <b>{s.objectId}</b> → {s.action}
                  <div className="muted">{s.rationale}</div>
                  {flow.awaiting === 'selection' && <button onClick={() => pick(i)}>This one</button>}
                </li>
              ))}
            </ul>
          )}
          {flow.graphVersion && <div className="ok">Scene updated → r10 v{flow.graphVersion}</div>}
        </div>
      )}
    </div>
  );
}
