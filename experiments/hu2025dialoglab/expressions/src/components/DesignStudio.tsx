// Process 1: authoring a conversation_design.
import { useEffect, useState } from 'react';
import type { ConversationDesign, DesignDraft, Placement, Scene } from '../../shared/types.ts';
import { api } from '../api.ts';
import { avatarById, contentById, svgUrl } from '../assets.ts';
import { defaultAgent, defaultParty, emptyDraft, exampleDraft, newScene, uid } from '../draft.ts';
import FlowEditor from './FlowEditor.tsx';
import LibraryPanel from './LibraryPanel.tsx';
import SceneView from './SceneView.tsx';
import SettingsPanel from './SettingsPanel.tsx';

interface Props {
  draft: DesignDraft;
  setDraft: (d: DesignDraft) => void;
  onCompiled: (d: ConversationDesign) => void;
}

export default function DesignStudio({ draft, setDraft, onCompiled }: Props) {
  const [sceneId, setSceneId] = useState<string | null>(draft.scenes[0]?.id ?? null);
  const [selUid, setSelUid] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ problems: string[]; conversationPrompts: { nodeId: string; prompt: string }[] } | null>(null);
  const [status, setStatus] = useState<string>('');
  const scene = draft.scenes.find((s) => s.id === sceneId) ?? draft.scenes[0];

  useEffect(() => {
    if (!draft.scenes.some((s) => s.id === sceneId)) setSceneId(draft.scenes[0]?.id ?? null);
  }, [draft.scenes, sceneId]);

  // tool_1 compose (preview): conversation_prompts update live as the human authors.
  useEffect(() => {
    const t = setTimeout(() => {
      api<typeof preview>('/designs/preview', { body: draft }).then(setPreview).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [draft]);

  // ---- select ----
  const toggleAvatar = (id: string) => {
    const on = draft.selectedAvatarIds.includes(id);
    setDraft({
      ...draft,
      selectedAvatarIds: on ? draft.selectedAvatarIds.filter((x) => x !== id) : [...draft.selectedAvatarIds, id],
      agentSettings: on ? draft.agentSettings : draft.agentSettings.some((a) => a.avatarId === id) ? draft.agentSettings : [...draft.agentSettings, defaultAgent(id)],
      scenes: on ? draft.scenes.map((s) => ({ ...s, placements: s.placements.filter((p) => p.itemId !== id) })) : draft.scenes,
    });
  };
  const toggleContent = (id: string) => {
    const on = draft.selectedContentIds.includes(id);
    setDraft({
      ...draft,
      selectedContentIds: on ? draft.selectedContentIds.filter((x) => x !== id) : [...draft.selectedContentIds, id],
      scenes: on
        ? draft.scenes.map((s) => ({ ...s, backgroundId: s.backgroundId === id ? null : s.backgroundId, placements: s.placements.filter((p) => p.itemId !== id) }))
        : draft.scenes,
    });
  };

  // ---- compose / modify scene ----
  const updateScene = (s: Scene, bump = true) =>
    setDraft({ ...draft, scenes: draft.scenes.map((x) => (x.id === s.id ? { ...s, version: bump ? x.version + 1 : x.version } : x)) });
  const addScene = () => {
    const s = newScene(`Scene ${draft.scenes.length + 1}`);
    const bgId = draft.selectedContentIds.find((id) => contentById(id)?.kind === 'background') ?? null;
    s.backgroundId = bgId;
    setDraft({ ...draft, scenes: [...draft.scenes, s], partySettings: [...draft.partySettings, defaultParty(s.id)] });
    setSceneId(s.id);
  };
  const duplicateScene = () => {
    if (!scene) return;
    const s: Scene = { ...scene, id: uid('scene'), name: `${scene.name} (copy)`, version: 1, placements: scene.placements.map((p) => ({ ...p, uid: uid('pl') })) };
    const party = draft.partySettings.find((p) => p.sceneId === scene.id);
    setDraft({ ...draft, scenes: [...draft.scenes, s], partySettings: [...draft.partySettings, { ...(party ?? defaultParty(s.id)), sceneId: s.id }] });
    setSceneId(s.id);
  };
  const deleteScene = () => {
    if (!scene || !confirm(`Delete scene "${scene.name}"? Snippets using it are removed too.`)) return;
    const nodeIds = draft.flow.nodes.filter((n) => n.sceneId === scene.id).map((n) => n.id);
    setDraft({
      ...draft,
      scenes: draft.scenes.filter((s) => s.id !== scene.id),
      partySettings: draft.partySettings.filter((p) => p.sceneId !== scene.id),
      flow: {
        startNodeId: nodeIds.includes(draft.flow.startNodeId ?? '') ? null : draft.flow.startNodeId,
        nodes: draft.flow.nodes.filter((n) => !nodeIds.includes(n.id)),
        edges: draft.flow.edges.filter((e) => !nodeIds.includes(e.from) && !nodeIds.includes(e.to)),
      },
      snippetSettings: draft.snippetSettings.filter((s) => !nodeIds.includes(s.nodeId)),
    });
  };
  const placeItem = (itemId: string, kind: Placement['kind'], x = 0.5, y = 0.62) => {
    if (!scene) return;
    if (kind === 'avatar' && scene.placements.some((p) => p.itemId === itemId)) return; // an avatar appears once per scene
    const p: Placement = { uid: uid('pl'), itemId, kind, x, y: kind === 'prop' ? Math.max(y, 0.5) : y, scale: kind === 'prop' ? 0.8 : 1 };
    updateScene({ ...scene, placements: [...scene.placements, p] });
    setSelUid(p.uid);
  };
  const selPlacement = scene?.placements.find((p) => p.uid === selUid);

  const compile = async () => {
    setStatus('Compiling…');
    try {
      const d = await api<ConversationDesign>('/designs/compile', { body: draft });
      setDraft({ ...d.draft });
      onCompiled(d);
      setStatus(`Compiled “${d.name}” v${d.version}.`);
    } catch (e) {
      const err = e as Error & { problems?: string[] };
      setStatus(err.problems ? `Cannot compile: ${err.problems.join(' ')}` : err.message);
    }
  };

  const selectedAvatars = draft.selectedAvatarIds.map(avatarById).filter(Boolean);
  const selectedProps = draft.selectedContentIds.map(contentById).filter((c) => c && c.kind === 'prop');
  const selectedBgs = draft.selectedContentIds.map(contentById).filter((c) => c && c.kind === 'background');
  const names = Object.fromEntries(draft.agentSettings.map((a) => [a.avatarId, a.name]));

  return (
    <div className="studio">
      <div className="studio-head">
        <input className="title-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <label className="inline">
          Human participant name <input value={draft.humanName} onChange={(e) => setDraft({ ...draft, humanName: e.target.value })} />
        </label>
        <span className="grow" />
        {draft.id && <span className="muted">editing {draft.id}</span>}
        <button onClick={() => confirm('Start a new empty design?') && setDraft(emptyDraft())}>New</button>
        <button onClick={() => setDraft(exampleDraft())}>Load example</button>
        <button className="primary" onClick={compile}>
          Compile conversation design
        </button>
      </div>
      {status && <div className={`status ${status.startsWith('Cannot') ? 'err' : ''}`}>{status}</div>}
      <div className="studio-grid">
        <LibraryPanel selectedAvatarIds={draft.selectedAvatarIds} selectedContentIds={draft.selectedContentIds} onToggleAvatar={toggleAvatar} onToggleContent={toggleContent} />

        <div className="panel scene-panel">
          <div className="tabs small-tabs">
            {draft.scenes.map((s) => (
              <button key={s.id} className={s.id === scene?.id ? 'active' : ''} onClick={() => setSceneId(s.id)}>
                {s.name} <small>v{s.version}</small>
              </button>
            ))}
            <button onClick={addScene}>+ Scene</button>
          </div>
          {scene ? (
            <>
              <div className="row">
                <input value={scene.name} onChange={(e) => updateScene({ ...scene, name: e.target.value }, false)} />
                <select value={scene.backgroundId ?? ''} onChange={(e) => updateScene({ ...scene, backgroundId: e.target.value || null })}>
                  <option value="">— background —</option>
                  {selectedBgs.map((b) => (
                    <option key={b!.id} value={b!.id}>
                      {b!.name}
                    </option>
                  ))}
                </select>
                <button onClick={duplicateScene}>Duplicate</button>
                <button className="danger" onClick={deleteScene}>
                  Delete
                </button>
              </div>
              <SceneView
                scene={scene}
                editable
                selectedUid={selUid}
                onSelect={setSelUid}
                names={names}
                onMove={(id, x, y) => setDraft({ ...draft, scenes: draft.scenes.map((s) => (s.id === scene.id ? { ...s, placements: s.placements.map((p) => (p.uid === id ? { ...p, x, y } : p)) } : s)) })}
                onMoveEnd={() => updateScene(scene)}
                onDropItem={(itemId, kind, x, y) => placeItem(itemId, kind, x, y)}
              />
              <div className="palette">
                <span className="muted">Selected items — drag onto the scene or click to add:</span>
                {[...selectedAvatars.map((a) => ({ id: a!.id, name: a!.name, svg: a!.svg, kind: 'avatar' as const })), ...selectedProps.map((p) => ({ id: p!.id, name: p!.name, svg: p!.svg, kind: 'prop' as const }))].map((it) => {
                  const placed = it.kind === 'avatar' && scene.placements.some((p) => p.itemId === it.id);
                  return (
                    <button
                      key={it.id}
                      className={`chip ${placed ? 'placed-chip' : ''}`}
                      draggable={!placed}
                      onDragStart={(e) => e.dataTransfer.setData('text/x-item', JSON.stringify({ itemId: it.id, kind: it.kind }))}
                      onClick={() => placeItem(it.id, it.kind, 0.2 + Math.random() * 0.6)}
                      disabled={placed}
                      title={placed ? 'Already in this scene' : `Add ${it.name}`}
                    >
                      <img src={svgUrl(it.svg)} alt="" /> {it.name}
                    </button>
                  );
                })}
              </div>
              {selPlacement && (
                <div className="row placement-tools">
                  <b>{(selPlacement.kind === 'avatar' ? avatarById(selPlacement.itemId) : contentById(selPlacement.itemId))?.name}</b>
                  <label className="inline">
                    Size
                    <input
                      type="range"
                      min={0.3}
                      max={2}
                      step={0.05}
                      value={selPlacement.scale}
                      onChange={(e) => updateScene({ ...scene, placements: scene.placements.map((p) => (p.uid === selPlacement.uid ? { ...p, scale: Number(e.target.value) } : p)) })}
                    />
                  </label>
                  <button className="danger small" onClick={() => { updateScene({ ...scene, placements: scene.placements.filter((p) => p.uid !== selPlacement.uid) }); setSelUid(null); }}>
                    Remove from scene
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="empty">
              <p>Select avatars and content in the library, then create a scene.</p>
              <button className="primary" onClick={addScene}>
                + Create first scene
              </button>
            </div>
          )}
        </div>

        <SettingsPanel
          agents={draft.agentSettings.filter((a) => draft.selectedAvatarIds.includes(a.avatarId))}
          party={scene ? draft.partySettings.find((p) => p.sceneId === scene.id) : undefined}
          scene={scene}
          onAgent={(a) => setDraft({ ...draft, agentSettings: draft.agentSettings.map((x) => (x.avatarId === a.avatarId ? a : x)) })}
          onParty={(p) =>
            setDraft({
              ...draft,
              partySettings: draft.partySettings.some((x) => x.sceneId === p.sceneId) ? draft.partySettings.map((x) => (x.sceneId === p.sceneId ? p : x)) : [...draft.partySettings, p],
            })
          }
        />
      </div>

      <div className="panel">
        <FlowEditor flow={draft.flow} scenes={draft.scenes} settings={draft.snippetSettings} onChange={(flow, snippetSettings) => setDraft({ ...draft, flow, snippetSettings })} />
      </div>

      <div className="panel">
        <h3>Conversation prompts <small className="muted">(composed by the compiler from scenes, flow and settings)</small></h3>
        {preview?.problems.length ? (
          <ul className="problems">
            {preview.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : preview ? (
          <p className="ok">Ready to compile.</p>
        ) : null}
        <div className="prompts">
          {preview?.conversationPrompts.map((p) => (
            <div key={p.nodeId} className="prompt-card">
              <b>{draft.snippetSettings.find((s) => s.nodeId === p.nodeId)?.title}</b>
              <pre>{p.prompt}</pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
