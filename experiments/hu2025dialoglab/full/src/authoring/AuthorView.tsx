// Process 1: Author scenes and conversation flow.
import { useMemo, useState } from 'react';
import type { ConversationDesign, DesignDraft } from '../types';
import { composeConversationPrompts, validateDraft } from './compose';
import { LibraryPicker } from './LibraryPicker';
import { SceneEditor } from './SceneEditor';
import { ParticipantPanel, PartyPanel } from './SettingsPanels';
import { SnippetFlowEditor } from './SnippetFlowEditor';
import { newParticipant } from '../seed';

interface Props {
  draft: DesignDraft;
  setDraft: (d: DesignDraft) => void;
  compiled: ConversationDesign | null;
  onCompile: () => Promise<void>;
  dirty: boolean;
}

export function AuthorView({ draft, setDraft, compiled, onCompile, dirty }: Props) {
  const [sceneId, setSceneId] = useState(draft.scenes[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  // [tool_1 compose] — conversation_prompts recomposed automatically from the configuration
  const prompts = useMemo(() => composeConversationPrompts(draft), [draft]);
  const issues = useMemo(() => validateDraft(draft), [draft]);

  const toggleAvatar = (avatarId: string) => {
    if (draft.selectedAvatarIds.includes(avatarId)) {
      const removed = new Set(draft.participants.filter((p) => p.avatarId === avatarId).map((p) => p.id));
      setDraft({
        ...draft,
        selectedAvatarIds: draft.selectedAvatarIds.filter((x) => x !== avatarId),
        participants: draft.participants.filter((p) => !removed.has(p.id)),
        parties: draft.parties.map((pt) => ({ ...pt, memberIds: pt.memberIds.filter((m) => !removed.has(m)) })),
        scenes: draft.scenes.map((s) => ({ ...s, placements: s.placements.filter((pl) => !removed.has(pl.refId)) })),
      });
    } else {
      setDraft({ ...draft, selectedAvatarIds: [...draft.selectedAvatarIds, avatarId], participants: [...draft.participants, newParticipant(avatarId)] });
    }
  };
  const toggleContent = (id: string) => {
    if (draft.selectedContentIds.includes(id))
      setDraft({
        ...draft,
        selectedContentIds: draft.selectedContentIds.filter((x) => x !== id),
        scenes: draft.scenes.map((s) => ({ ...s, placements: s.placements.filter((pl) => pl.refId !== id) })),
      });
    else setDraft({ ...draft, selectedContentIds: [...draft.selectedContentIds, id] });
  };

  const compile = async () => {
    setSaving(true);
    try {
      await onCompile();
    } finally {
      setSaving(false);
    }
  };
  const hasErrors = issues.some((i) => i.level === 'error');

  return (
    <div className="author">
      <LibraryPicker
        draft={draft}
        toggleAvatar={toggleAvatar}
        toggleContent={toggleContent}
        addCustomContent={(c) => setDraft({ ...draft, customContent: [...draft.customContent, c], selectedContentIds: [...draft.selectedContentIds, c.id] })}
      />
      <div className="author-main">
        <SceneEditor draft={draft} setDraft={setDraft} sceneId={sceneId} setSceneId={setSceneId} />
        <SnippetFlowEditor draft={draft} setDraft={setDraft} />
        <div className="panel prompts">
          <div className="row spread">
            <h3>Composed conversation prompts</h3>
            <div className="row">
              <span className="muted small">
                {compiled ? `Saved design v${compiled.version}${dirty ? ' · unsaved changes' : ''}` : 'not compiled yet'}
              </span>
              <button className="primary" onClick={compile} disabled={saving || hasErrors}>
                {saving ? 'Saving…' : 'Compile & save design'}
              </button>
            </div>
          </div>
          {issues.map((i, k) => (
            <div key={k} className={i.level}>
              {i.level === 'error' ? '⛔' : '⚠️'} {i.message}
            </div>
          ))}
          <p className="muted small">Composed automatically from scenes, personas, parties and snippet settings; these become the scripted context for every turn.</p>
          {prompts.map((p, i) => (
            <details key={p.snippetId} open={i === 0}>
              <summary>Snippet {i + 1}</summary>
              <pre>{p.prompt}</pre>
            </details>
          ))}
        </div>
      </div>
      <div className="author-side">
        <ParticipantPanel draft={draft} setDraft={setDraft} />
        <PartyPanel draft={draft} setDraft={setDraft} sceneId={sceneId} />
      </div>
    </div>
  );
}
