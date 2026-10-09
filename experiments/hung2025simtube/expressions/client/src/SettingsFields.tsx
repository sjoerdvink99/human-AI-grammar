import type { PipelineSettings } from './api.ts';

const FIELDS: [keyof PipelineSettings, string, number, number][] = [
  ['maxFrames', 'Frames sampled from the video', 1, 24],
  ['topK', 'Commenting viewers (top-matching personas)', 2, 20],
  ['threads', 'Comments that get reply threads', 0, 10],
  ['repliesPerThread', 'Max replies per thread', 1, 6],
];

export function SettingsFields({ value, onChange }: { value: PipelineSettings; onChange: (s: PipelineSettings) => void }) {
  return (
    <div className="settings">
      {FIELDS.map(([k, label, min, max]) => (
        <label key={k}>
          <span>{label}</span>
          <input
            type="number"
            min={min}
            max={max}
            value={value[k]}
            onChange={(e) => onChange({ ...value, [k]: Math.max(min, Math.min(max, Number(e.target.value) || min)) })}
          />
        </label>
      ))}
    </div>
  );
}
