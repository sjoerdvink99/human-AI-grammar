import { useEffect, useState } from 'react';
import type { MetadataInput } from './api.ts';

/** Inputs for video_metadata (record) and thumbnail (visual). */
export function MetadataForm({
  value,
  onChange,
  thumbnail,
  onThumbnail,
  currentThumbUrl,
}: {
  value: MetadataInput;
  onChange: (m: MetadataInput) => void;
  thumbnail: File | null;
  onThumbnail: (f: File | null) => void;
  currentThumbUrl?: string | null;
}) {
  const [tagText, setTagText] = useState(value.tags.join(', '));
  useEffect(() => setTagText(value.tags.join(', ')), [value.tags.join('|')]);
  const preview = thumbnail ? URL.createObjectURL(thumbnail) : currentThumbUrl;
  const set = (k: keyof MetadataInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });

  return (
    <div className="meta-form">
      <label>
        Title <span className="req">*</span>
        <input value={value.title} onChange={set('title')} maxLength={200} placeholder="What is your video called?" />
      </label>
      <label>
        Description
        <textarea value={value.description} onChange={set('description')} rows={4} placeholder="The description viewers see under the video" />
      </label>
      <div className="row2">
        <label>
          Channel name
          <input value={value.channel} onChange={set('channel')} placeholder="e.g. KitchenQuick" />
        </label>
        <label>
          Category
          <input value={value.category} onChange={set('category')} placeholder="e.g. Food, Education, Gaming" list="categories" />
          <datalist id="categories">
            {['Education', 'Entertainment', 'Film & Animation', 'Food', 'Gaming', 'Howto & Style', 'Music', 'News & Politics', 'People & Blogs', 'Pets & Animals', 'Science & Technology', 'Sports', 'Travel & Events'].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>
      <label>
        Tags <span className="muted small">(comma separated)</span>
        <input
          value={tagText}
          onChange={(e) => setTagText(e.target.value)}
          onBlur={() => onChange({ ...value, tags: tagText.split(',').map((t) => t.trim()).filter(Boolean) })}
          placeholder="sourdough, breakfast, quick recipe"
        />
      </label>
      <div className="thumb-field">
        <div>
          <div className="label">Thumbnail</div>
          <input type="file" accept="image/*" onChange={(e) => onThumbnail(e.target.files?.[0] ?? null)} />
          <p className="muted small">Optional. Without one, the comment writers see only the title and video.</p>
        </div>
        {preview ? <img className="thumb-preview" src={preview} alt="thumbnail preview" /> : <div className="thumb-preview thumb-ph" />}
      </div>
    </div>
  );
}
