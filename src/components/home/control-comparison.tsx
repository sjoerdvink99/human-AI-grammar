import { GraphView } from "@/components/grammar/graph-view";
import { processGraph } from "@/domain/grammar/graph";
import { parseProcessOrThrow } from "@/domain/grammar/parser";

const designs = [
  {
    title: "The model decides",
    text: "One request, one result. The person has no say after the prompt.",
    expression: "(brief_1: instruction language) -> [model generate] -> (poster_1: artifact visual)",
  },
  {
    title: "The person chooses",
    text: "The model proposes several options, and a person picks the one that continues.",
    expression: "(brief_1: instruction language) -> [model generate] -> (posters_1: artifact visual) -> [human select] -> (poster_1: artifact visual)",
  },
  {
    title: "The person steers",
    text: "The person comments on the result, the model revises it, and the round repeats.",
    expression:
      "(brief_1: instruction language) -> [model generate] -> (poster_1: artifact visual) -> [human evaluate] -> (poster_1) + (feedback_1: evaluation language) -> [model modify] -> (poster_1)",
  },
].map(({ expression, ...design }) => ({ ...design, graph: processGraph(parseProcessOrThrow(expression)) }));

export function ControlComparison() {
  return (
    <ol className="space-y-6">
      {designs.map(({ title, text, graph }) => (
        <li key={title} className="reveal grid items-center gap-x-12 gap-y-8 rounded-2xl bg-wash p-6 sm:p-10 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div>
            <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-pretty text-muted">{text}</p>
          </div>
          <GraphView graph={graph} surface="wash" fit />
        </li>
      ))}
    </ol>
  );
}
