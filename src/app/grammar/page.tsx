import type { Metadata } from "next";
import Link from "next/link";
import { Expression } from "@/components/grammar/expression";
import { GrammarDefinition } from "@/components/grammar/grammar-definition";
import { GraphView } from "@/components/grammar/graph-view";
import { Identifier } from "@/components/grammar/identifier";
import { GraphLegend } from "@/components/grammar/overview";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/ui/section";
import { processGraph } from "@/domain/grammar/graph";
import { parseProcess } from "@/domain/grammar/parser";

export const metadata: Metadata = { title: "Grammar" };

const notation = [
  { form: "(id: role medium)", meaning: "a representation: a typed piece of information" },
  { form: "a + b", meaning: "representations present together in one state" },
  { form: "(…)*", meaning: "a collection: many items of the same kind" },
  { form: "[actor op]", meaning: "a transformation performed by a human, model, or tool" },
  { form: "[…]~", meaning: "a generative transformation: it creates new content" },
  { form: "… -> (id_1)", meaning: "a loop: a step that ends in an earlier state goes back to it" },
  { form: "=(id)", meaning: "shorthand in displayed expressions: carried over unchanged from the previous state" },
  { form: "| …", meaning: "an open vocabulary: listed terms are seeds, new terms are allowed" },
];

const examples = [
  {
    title: "Transformation",
    text: "An actor turns one representation into another. Here a model translates a text.",
    expression: `(text_1: artifact language)
-> [model translate]
-> (text_2: artifact language)`,
  },
  {
    title: "Generation",
    text: "A tilde marks a transformation that creates new content rather than reshaping what it was given.",
    expression: `(prompt_1: instruction language)
-> [model generate]~
-> (image_1: artifact visual)`,
  },
  {
    title: "Collection",
    text: "A star marks many items of one kind. The model writes several drafts, the user selects one.",
    expression: `(prompt_1: instruction language)
-> [model generate]~
-> (drafts_1: artifact language)*
-> [human select]
-> (draft_1: artifact language)`,
  },
  {
    title: "Composite state",
    text: "A state can hold several representations. The image is carried over unchanged while the user adds a rating to it.",
    expression: `(sketch_1: artifact visual) + (prompt_1: instruction language)
-> [model generate]~
-> (image_1: artifact visual)
-> [human evaluate]
-> (image_1: artifact visual) + (rating_1: evaluation numeric)`,
  },
  {
    title: "Loop",
    text: "A process that ends in an earlier state returns to it. The user rewrites the prompt until the image is right.",
    expression: `(prompt_1: instruction language)
-> [model generate]~
-> (image_1: artifact visual)
-> [human modify]
-> (prompt_1: instruction language)`,
  },
  {
    title: "Together",
    text: "A model writes code from a specification, a tool runs it, and the user revises the specification from the output.",
    expression: `(spec_1: instruction language)
-> [model generate]~
-> (code_1: artifact formal)
-> [tool execute]
-> (code_1: artifact formal) + (output_1: evaluation record)
-> [human modify]
-> (spec_1: instruction language)`,
  },
].map((example) => {
  const parsed = parseProcess(example.expression);
  if (!parsed.ok) throw new Error(`Invalid example: ${example.title}`);
  return { ...example, process: parsed.process, graph: processGraph(parsed.process) };
});

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">{children}</h2>
);

export default function GrammarPage() {
  return (
    <>
      <PageHeader
        title="Grammar"
        description="A Human-AI system is described as processes: states of typed representations connected by transformations performed by humans, models, and tools."
      />

      <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-14">
        <section>
          <Heading>Definition</Heading>
          <GrammarDefinition />
        </section>

        <section>
          <Heading>Notation</Heading>
          <dl className="space-y-1 text-[13px] leading-6">
            {notation.map(({ form, meaning }) => (
              <div key={form} className="grid grid-cols-[9.5rem_1fr] gap-3">
                <dt className="font-mono">{form}</dt>
                <dd className="text-muted">{meaning}</dd>
              </div>
            ))}
            <div className="grid grid-cols-[9.5rem_1fr] gap-3">
              <dt className="font-mono">
                <Identifier name="model_1" />
              </dt>
              <dd className="text-muted">an actor instance; identifiers carry subscript indices</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-faint">
            Terms in use across the corpus are listed under{" "}
            <Link href="/vocabulary" className="text-accent hover:underline">
              Vocabulary
            </Link>
          </p>
        </section>
      </div>

      <Section
        title="Examples"
        aside={<GraphLegend graphs={examples.map(({ graph }) => graph)} />}
      >
        <ol className="divide-y divide-line border-y border-line">
          {examples.map(({ title, text, process, graph }, index) => (
            <li key={title} className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-center gap-14 py-7">
              <div>
                <h3 className="text-[13px] font-medium">
                  <span className="mr-2 font-mono text-xs text-faint">{index + 1}</span>
                  {title}
                </h3>
                <p className="mt-1 mb-4 text-[13px] text-muted">{text}</p>
                <Expression process={process} />
              </div>
              <GraphView graph={graph} />
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}
