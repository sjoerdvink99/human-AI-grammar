// Process 1, [human compose] selected_avatars + selected_content → scene, and [human modify] scene_1 → scene_2.
import { useRef } from 'react';
import { AVAILABLE_AVATARS } from '../library';
import type { DesignDraft, Placement, Scene } from '../types';
import { allContent } from './compose';
import { uid } from '../seed';

interface Props {
  draft: DesignDraft;
  scene: Scene;
  updateScene: (s: Scene) => void;
  /** ids of participants currently speaking/highlighted (used by Simulate) */
  speakingId?: string | null;
  thinkingId?: string | null;
  readOnly?: boolean;
  bubbles?: Record<string, string>;
}

export function avatarFor(draft: DesignDraft, participantId: string) {
  const p = draft.participants.find((x) => x.id === participantId);
  return { p, av: AVAILABLE_AVATARS.find((a) => a.id === p?.avatarId) };
}

export function SceneStage({ draft, scene, updateScene, speakingId, thinkingId, readOnly, bubbles }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const content = allContent(draft);

  const posFromEvent = (clientX: number, clientY: number) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: Math.min(0.97, Math.max(0.03, (clientX - r.left) / r.width)), y: Math.min(0.95, Math.max(0.05, (clientY - r.top) / r.height)) };
  };

  const startDrag = (pl: Placement, e: React.PointerEvent) => {
    if (readOnly) return;
    e.preventDefault();
    const move = (ev: PointerEvent) => {
      const { x, y } = posFromEvent(ev.clientX, ev.clientY);
      updateScene({ ...scene, placements: scene.placements.map((p) => (p.id === pl.id ? { ...p, x, y } : p)) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const data = e.dataTransfer.getData('text/plain');
    if (!data || readOnly) return;
    const [type, refId] = data.split(':') as [Placement['type'], string];
    if (scene.placements.some((p) => p.refId === refId)) return;
    const { x, y } = posFromEvent(e.clientX, e.clientY);
    updateScene({ ...scene, placements: [...scene.placements, { id: uid('pl'), type, refId, x, y }] });
  };

  const remove = (id: string) => updateScene({ ...scene, placements: scene.placements.filter((p) => p.id !== id) });

  return (
    <div className="stage" ref={stageRef} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {scene.placements.length === 0 && !readOnly && <div className="stage-hint">Drag selected avatars and content here</div>}
      {scene.placements
        .slice()
        .sort((a, b) => (a.type === 'content' ? -1 : 1) - (b.type === 'content' ? -1 : 1))
        .map((pl) => {
          if (pl.type === 'content') {
            const c = content.find((x) => x.id === pl.refId);
            if (!c) return null;
            return (
              <div key={pl.id} className="placed content" style={{ left: `${pl.x * 100}%`, top: `${pl.y * 100}%` }} onPointerDown={(e) => startDrag(pl, e)} title={c.description}>
                <img src={c.src} alt={c.label} draggable={false} />
                {!readOnly && (
                  <button className="remove" onPointerDown={(e) => e.stopPropagation()} onClick={() => remove(pl.id)}>
                    ✕
                  </button>
                )}
              </div>
            );
          }
          const { p, av } = avatarFor(draft, pl.refId);
          if (!p) return null;
          const speaking = speakingId === p.id;
          const thinking = thinkingId === p.id;
          return (
            <div
              key={pl.id}
              className={`placed person ${speaking ? 'speaking' : ''} ${thinking ? 'thinking' : ''} ${p.kind}`}
              style={{ left: `${pl.x * 100}%`, top: `${pl.y * 100}%` }}
              onPointerDown={(e) => startDrag(pl, e)}
            >
              {bubbles?.[p.id] && <div className="bubble">{bubbles[p.id]}</div>}
              <img src={av?.svg} alt={p.name} draggable={false} />
              <span className="name">
                {p.name}
                {p.kind === 'human' ? ' 👤' : ''}
              </span>
              {!readOnly && (
                <button className="remove" onPointerDown={(e) => e.stopPropagation()} onClick={() => remove(pl.id)}>
                  ✕
                </button>
              )}
            </div>
          );
        })}
    </div>
  );
}

export function SceneEditor({ draft, setDraft, sceneId, setSceneId }: { draft: DesignDraft; setDraft: (d: DesignDraft) => void; sceneId: string; setSceneId: (id: string) => void }) {
  const scene = draft.scenes.find((s) => s.id === sceneId) ?? draft.scenes[0];
  const updateScene = (s: Scene) => setDraft({ ...draft, scenes: draft.scenes.map((x) => (x.id === s.id ? s : x)) });
  const addScene = () => {
    const s: Scene = { id: uid('scene'), name: `Scene ${draft.scenes.length + 1}`, placements: [], partyIds: [] };
    setDraft({ ...draft, scenes: [...draft.scenes, s] });
    setSceneId(s.id);
  };
  const duplicate = () => {
    const s: Scene = { ...structuredClone(scene), id: uid('scene'), name: `${scene.name} (copy)`, placements: scene.placements.map((p) => ({ ...p, id: uid('pl') })) };
    setDraft({ ...draft, scenes: [...draft.scenes, s] });
    setSceneId(s.id);
  };
  const deleteScene = () => {
    if (draft.scenes.length <= 1) return;
    const rest = draft.scenes.filter((s) => s.id !== scene.id);
    setDraft({ ...draft, scenes: rest, flow: { ...draft.flow, nodes: draft.flow.nodes.map((n) => (n.sceneId === scene.id ? { ...n, sceneId: rest[0].id } : n)) } });
    setSceneId(rest[0].id);
  };
  const content = allContent(draft);
  const trayPeople = draft.participants.filter((p) => !scene?.placements.some((pl) => pl.refId === p.id));
  const trayContent = draft.selectedContentIds.map((id) => content.find((c) => c.id === id)).filter((c) => c && !scene?.placements.some((pl) => pl.refId === c.id));
  const quickAdd = (type: Placement['type'], refId: string) =>
    updateScene({ ...scene, placements: [...scene.placements, { id: uid('pl'), type, refId, x: 0.2 + Math.random() * 0.6, y: type === 'content' ? 0.25 : 0.7 }] });

  if (!scene) return null;
  return (
    <div className="panel scene-editor">
      <div className="tabs">
        {draft.scenes.map((s) => (
          <button key={s.id} className={s.id === scene.id ? 'on' : ''} onClick={() => setSceneId(s.id)}>
            {s.name}
          </button>
        ))}
        <button onClick={addScene} title="Add scene">
          + Scene
        </button>
      </div>
      <div className="row">
        <input className="scene-name" value={scene.name} onChange={(e) => updateScene({ ...scene, name: e.target.value })} />
        <button onClick={duplicate}>Duplicate</button>
        <button onClick={deleteScene} disabled={draft.scenes.length <= 1}>
          Delete
        </button>
      </div>
      <div className="tray">
        <span className="muted small">Selected, not yet placed (drag or click):</span>
        {trayPeople.map((p) => {
          const av = AVAILABLE_AVATARS.find((a) => a.id === p.avatarId);
          return (
            <img key={p.id} src={av?.svg} title={p.name} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', `participant:${p.id}`)} onClick={() => quickAdd('participant', p.id)} />
          );
        })}
        {trayContent.map((c) => (
          <img key={c!.id} className="content-thumb" src={c!.src} title={c!.label} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', `content:${c!.id}`)} onClick={() => quickAdd('content', c!.id)} />
        ))}
        {trayPeople.length + trayContent.length === 0 && <span className="muted small">— everything selected is placed</span>}
      </div>
      <SceneStage draft={draft} scene={scene} updateScene={updateScene} />
      <div className="scene-parties">
        <span className="muted small">Parties active in this scene:</span>
        {draft.parties.map((pt) => (
          <label key={pt.id}>
            <input
              type="checkbox"
              checked={scene.partyIds.includes(pt.id)}
              onChange={(e) => updateScene({ ...scene, partyIds: e.target.checked ? [...scene.partyIds, pt.id] : scene.partyIds.filter((x) => x !== pt.id) })}
            />
            {pt.name}
          </label>
        ))}
        {draft.parties.length === 0 && <span className="muted small">none defined (placed participants take turns round-robin)</span>}
      </div>
    </div>
  );
}
