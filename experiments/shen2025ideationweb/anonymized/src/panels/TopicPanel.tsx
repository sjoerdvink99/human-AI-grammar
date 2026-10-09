// Process 1: (r1 topic) → [tool_1 compose] → [model_1 generate]~ → (r3* ideas) → [tool_1 compose] → (r4 graph)
import type { IdeaGraph } from "../../shared/types";
import { composeGraph } from "../../shared/tools";
import { api } from "../api";

interface Props {
  topic: string;
  setTopic(t: string): void;
  hasGraph: boolean;
  busy: string | null;
  run(label: string, fn: () => Promise<void>): Promise<void>;
  onGraph(g: IdeaGraph, prompt: string): void;
}

export function TopicPanel({ topic, setTopic, hasGraph, busy, run, onGraph }: Props) {
  const generate = () =>
    run("Generating first branches", async () => {
      if (hasGraph && !confirm("Generate a new map from this topic? The current map will be replaced.")) return;
      const { prompt, output } = await api.generate(topic); // r2 composed server-side, r3* returned
      onGraph(composeGraph(topic, output), prompt); // r4
    });

  return (
    <section className="panel">
      <h3>Topic</h3>
      <textarea
        rows={3}
        placeholder="e.g. How could a small town reduce car traffic in its centre?"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && topic.trim().length >= 2 && !busy) generate();
        }}
      />
      <button className="primary" disabled={!!busy || topic.trim().length < 2} onClick={generate}>
        {hasGraph ? "Regenerate map" : "Generate map"}
      </button>
    </section>
  );
}
