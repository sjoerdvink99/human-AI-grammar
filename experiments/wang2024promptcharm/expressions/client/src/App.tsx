import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { useAppState } from "./state.ts";
import type { ModifierFrequency } from "../../shared/types.ts";
import { PromptPanel } from "./components/PromptPanel.tsx";
import { ModifierPanel } from "./components/ModifierPanel.tsx";
import { StyleExplorer } from "./components/StyleExplorer.tsx";
import { ImageStage } from "./components/ImageStage.tsx";
import { VersionHistory } from "./components/VersionHistory.tsx";

export function App() {
  const app = useAppState();
  const [modifierFrequencies, setFreqs] = useState<ModifierFrequency[]>([]);
  const [popularModifiers, setPopular] = useState<string[]>([]);
  const [selectedModifier, setSelectedModifier] = useState<string | null>(null);

  useEffect(() => {
    api.modifiers().then((r) => { setFreqs(r.modifierFrequencies); setPopular(r.popularModifiers); }).catch(() => {});
  }, []);

  return (
    <div className="layout">
      <header>
        <h1>System X <small>prompt studio</small></h1>
      </header>
      <aside className="left">
        <PromptPanel app={app} selectedModifier={selectedModifier} onSelectModifier={setSelectedModifier} />
        <ModifierPanel
          app={app}
          selectedModifier={selectedModifier}
          onClear={() => setSelectedModifier(null)}
          modifierFrequencies={modifierFrequencies}
          popularModifiers={popularModifiers}
        />
        <StyleExplorer app={app} popularModifiers={popularModifiers} />
      </aside>
      <main>
        <ImageStage app={app} />
      </main>
      <aside className="right">
        <VersionHistory app={app} />
      </aside>
    </div>
  );
}
