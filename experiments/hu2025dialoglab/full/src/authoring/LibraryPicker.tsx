// Process 1, [human select]: available_avatars + available_content → selected_avatars + selected_content
import { AVAILABLE_AVATARS } from '../library';
import type { ContentItem, DesignDraft } from '../types';
import { allContent } from './compose';
import { uid } from '../seed';

interface Props {
  draft: DesignDraft;
  toggleAvatar: (id: string) => void;
  toggleContent: (id: string) => void;
  addCustomContent: (c: ContentItem) => void;
}

export function LibraryPicker({ draft, toggleAvatar, toggleContent, addCustomContent }: Props) {
  const upload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const description = prompt('Describe what this content shows (used in prompts):', file.name) ?? file.name;
      addCustomContent({ id: uid('ct'), label: file.name.replace(/\.[^.]+$/, ''), description, src: String(reader.result) });
    };
    reader.readAsDataURL(file);
  };
  return (
    <div className="panel library">
      <h3>Avatars</h3>
      <p className="muted small">Click to select participants for this conversation.</p>
      <div className="grid-pick">
        {AVAILABLE_AVATARS.map((a) => {
          const on = draft.selectedAvatarIds.includes(a.id);
          return (
            <button key={a.id} className={`pick ${on ? 'on' : ''}`} onClick={() => toggleAvatar(a.id)} title={on ? 'Deselect' : 'Select'}>
              <img src={a.svg} alt={a.label} />
              <span>{a.label}</span>
            </button>
          );
        })}
      </div>
      <h3>Shared content</h3>
      <div className="grid-pick content">
        {allContent(draft).map((c) => {
          const on = draft.selectedContentIds.includes(c.id);
          return (
            <button key={c.id} className={`pick ${on ? 'on' : ''}`} onClick={() => toggleContent(c.id)} title={c.description}>
              <img src={c.src} alt={c.label} />
              <span>{c.label}</span>
            </button>
          );
        })}
      </div>
      <label className="upload">
        + Upload image
        <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} hidden />
      </label>
    </div>
  );
}
