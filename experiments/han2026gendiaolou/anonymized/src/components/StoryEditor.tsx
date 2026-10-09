// r1 — story (artifact language), shared by every process.
export function StoryEditor({ story, onChange }: { story: string; onChange: (s: string) => void }) {
  const paragraphs = story.split(/\n\s*\n/).filter((p) => p.trim()).length;
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>Story</h2>
        <span className="muted">{paragraphs} paragraphs · separate paragraphs with a blank line</span>
      </div>
      <textarea className="story" value={story} onChange={(e) => onChange(e.target.value)} spellCheck />
    </div>
  );
}
