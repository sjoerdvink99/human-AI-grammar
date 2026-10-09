import type { GenerationSettings, Run } from "../../../shared/types";

interface Props {
  prompt: string;
  setPrompt: (p: string) => void;
  settings: GenerationSettings;
  setSettings: (s: GenerationSettings) => void;
  onGenerate: () => void;
  run: Run | null;
  busy: boolean;
  error: string | null;
  onRegenerate: (imageId: string) => void;
}

/** Prompt Panel: prompt_1 + generation_settings_1 input, pipeline progress, generated_images_1. */
export function PromptPanel({ prompt, setPrompt, settings, setSettings, onGenerate, run, busy, error, onRegenerate }: Props) {
  const set = (patch: Partial<GenerationSettings>) => setSettings({ ...settings, ...patch });
  return (
    <section className="panel">
      <h2>Prompt</h2>
      <textarea
        value={prompt}
        rows={4}
        maxLength={600}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="Describe the image, e.g. a fox in a snowy forest, watercolor, soft lighting"
      />
      <div className="settings">
        <label>
          Guidance scale min
          <input type="number" min={1} max={30} step={0.5} value={settings.guidanceMin}
            onChange={(e) => set({ guidanceMin: Number(e.target.value) })} />
        </label>
        <label>
          max
          <input type="number" min={1} max={30} step={0.5} value={settings.guidanceMax}
            onChange={(e) => set({ guidanceMax: Number(e.target.value) })} />
        </label>
        <label>
          Images
          <input type="number" min={1} max={12} value={settings.count} onChange={(e) => set({ count: Number(e.target.value) })} />
        </label>
      </div>
      <button className="primary" disabled={busy || !prompt.trim()} onClick={onGenerate}>
        {busy ? "Working…" : run ? "Generate again" : "Generate"}
      </button>
      {error && <div className="error">{error}</div>}
      {run && (
        <>
          <ol className="stages">
            {run.stages.map((s) => (
              <li key={s.key} className={s.status}>
                <span className="dot" /> {s.label}
                {s.detail && <span className="detail"> · {s.detail}</span>}
              </li>
            ))}
          </ol>
          <div className="gen-strip">
            {run.generatedImages.map((g) => (
              <figure key={g.id} className={`gen ${g.status}`} title={g.error ?? `${g.id} · guidance ${g.params.guidanceScale} · seed ${g.params.seed}`}>
                {g.status === "done" ? <img src={g.url} alt={g.prompt} /> : <div className="placeholder">{g.status === "pending" ? "…" : "✕"}</div>}
                <figcaption>
                  cfg {g.params.guidanceScale}
                  {g.status !== "pending" && !busy && (
                    <button className="link" onClick={() => onRegenerate(g.id)} title="Regenerate with the same parameters">↻</button>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
