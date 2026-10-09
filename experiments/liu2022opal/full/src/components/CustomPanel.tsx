import { useState } from "react";
import type { GenerationSource } from "../../shared/types.ts";

interface Props {
  defaultGenerationStyles: string[];
  onGenerate: (source: GenerationSource, subjects: string[]) => void;
}

/** Process 14 (custom subject × default styles) and process 15 (free-form prompt). */
export function CustomPanel({ defaultGenerationStyles, onGenerate }: Props) {
  const [customSubject, setCustomSubject] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  return (
    <div className="custom-panel">
      <h4>Custom subject</h4>
      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (customSubject.trim()) onGenerate("customSubject", [customSubject]);
        }}
      >
        <input placeholder="e.g. empty school desk" value={customSubject} onChange={(e) => setCustomSubject(e.target.value)} />
        <button className="primary" disabled={!customSubject.trim()}>
          Generate {defaultGenerationStyles.length}
        </button>
      </form>
      <p className="hint">Drawn in the default styles: {defaultGenerationStyles.join(" · ")}.</p>

      <h4>Custom prompt</h4>
      <textarea
        rows={4}
        placeholder="A free-form text-to-image prompt, used as-is."
        value={customPrompt}
        onChange={(e) => setCustomPrompt(e.target.value)}
      />
      <button className="primary" disabled={!customPrompt.trim()} onClick={() => onGenerate("customPrompt", [customPrompt])}>
        Generate image
      </button>
    </div>
  );
}
