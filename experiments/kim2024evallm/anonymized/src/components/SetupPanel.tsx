// Process 1 [human specify] r4, r5 and the r1 editor ([human modify] closes the loop); r2 list.
import { useStore } from "../store";
import { MODELS, type ModelName } from "../../shared/types";
import { INPUT_PLACEHOLDER, uid } from "../../shared/tools";
import { Section } from "./common";

export function PromptEditor() {
  const prompt = useStore((s) => s.prompt);
  const set = useStore((s) => s.set);
  return (
    <Section title="Prompt" id="r1">
      <textarea className="prompt" value={prompt} rows={8} onChange={(e) => set({ prompt: e.target.value })} />
      {!prompt.includes(INPUT_PLACEHOLDER) && <p className="hint">No <code>{INPUT_PLACEHOLDER}</code> placeholder: each input will be appended to the prompt.</p>}
    </Section>
  );
}

export function ConfigPanel() {
  const { configs, runSettings, set } = useStore();
  const update = (id: string, patch: object) => set({ configs: configs.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  return (
    <Section title="Generation configurations" id="r4"
      actions={<button className="ghost" onClick={() => set({ configs: [...configs, { id: uid("cfg"), name: `Config ${configs.length + 1}`, model: "haiku", system: "You are a helpful assistant." }] })}>+ Add</button>}>
      {configs.map((c) => (
        <div key={c.id} className="config">
          <div className="row">
            <input value={c.name} onChange={(e) => update(c.id, { name: e.target.value })} aria-label="Configuration name" />
            <select value={c.model} onChange={(e) => update(c.id, { model: e.target.value as ModelName })}>
              {MODELS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <button className="icon" title="Remove" disabled={configs.length <= 1} onClick={() => set({ configs: configs.filter((x) => x.id !== c.id) })}>×</button>
          </div>
          <textarea rows={2} placeholder="System prompt" value={c.system} onChange={(e) => update(c.id, { system: e.target.value })} />
        </div>
      ))}
      <h4>Run settings <code className="rid">r5</code></h4>
      <div className="row settings">
        <label>Repetitions <input type="number" min={1} max={5} value={runSettings.repetitions}
          onChange={(e) => set({ runSettings: { ...runSettings, repetitions: Math.max(1, Math.min(5, +e.target.value || 1)) } })} /></label>
        <label>Judge <select value={runSettings.judgeModel} onChange={(e) => set({ runSettings: { ...runSettings, judgeModel: e.target.value as ModelName } })}>
          {MODELS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Parallel <input type="number" min={1} max={8} value={runSettings.concurrency}
          onChange={(e) => set({ runSettings: { ...runSettings, concurrency: Math.max(1, Math.min(8, +e.target.value || 1)) } })} /></label>
      </div>
    </Section>
  );
}

export function TestInputsPanel({ onOpenDataset }: { onOpenDataset: () => void }) {
  const { testInputs, set } = useStore();
  return (
    <Section title={`Test inputs (${testInputs.length})`} id="r2"
      actions={<button className="ghost" onClick={onOpenDataset}>Pick from dataset →</button>}>
      <ul className="inputs">
        {testInputs.map((t) => (
          <li key={t.id}><span>{t.text}</span><button className="icon" onClick={() => set({ testInputs: testInputs.filter((x) => x.id !== t.id) })}>×</button></li>
        ))}
      </ul>
      {!testInputs.length && <p className="muted">No inputs selected. Pick them from the dataset.</p>}
    </Section>
  );
}
