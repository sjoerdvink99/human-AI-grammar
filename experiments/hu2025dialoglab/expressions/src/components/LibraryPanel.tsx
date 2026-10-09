// Process 1, [human select]: available_avatars + available_content -> selected_avatars + selected_content
import { AVAILABLE_AVATARS, AVAILABLE_CONTENT, svgUrl } from '../assets.ts';

interface Props {
  selectedAvatarIds: string[];
  selectedContentIds: string[];
  onToggleAvatar: (id: string) => void;
  onToggleContent: (id: string) => void;
}

export default function LibraryPanel({ selectedAvatarIds, selectedContentIds, onToggleAvatar, onToggleContent }: Props) {
  return (
    <div className="panel library">
      <h3>Library</h3>
      <p className="hint">Click to select the avatars and content for this conversation.</p>
      <h4>Avatars</h4>
      <div className="thumbs">
        {AVAILABLE_AVATARS.map((a) => (
          <button key={a.id} className={`thumb ${selectedAvatarIds.includes(a.id) ? 'on' : ''}`} onClick={() => onToggleAvatar(a.id)} title={a.name}>
            <img src={svgUrl(a.svg)} alt="" />
            <span>{a.name}</span>
          </button>
        ))}
      </div>
      <h4>Backgrounds</h4>
      <div className="thumbs wide">
        {AVAILABLE_CONTENT.filter((c) => c.kind === 'background').map((c) => (
          <button key={c.id} className={`thumb ${selectedContentIds.includes(c.id) ? 'on' : ''}`} onClick={() => onToggleContent(c.id)}>
            <img src={svgUrl(c.svg)} alt="" />
            <span>{c.name}</span>
          </button>
        ))}
      </div>
      <h4>Props</h4>
      <div className="thumbs">
        {AVAILABLE_CONTENT.filter((c) => c.kind === 'prop').map((c) => (
          <button key={c.id} className={`thumb ${selectedContentIds.includes(c.id) ? 'on' : ''}`} onClick={() => onToggleContent(c.id)}>
            <img src={svgUrl(c.svg)} alt="" />
            <span>{c.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
