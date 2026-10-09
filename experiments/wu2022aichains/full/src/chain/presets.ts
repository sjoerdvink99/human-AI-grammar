import type { Chain, Layer, LayerKind, Role, Step, Value } from "./types";

const now = () => Date.now();

export function layer(id: string, name: string, kind: LayerKind, role: Role = "artifact", value?: Value): Layer {
  return {
    id, name, kind, role,
    versions: value === undefined ? [] : [{ value, source: "preset", at: now() }],
    current: 0,
  };
}

export function step(s: Omit<Step, "prompts"> & { prompt: string }): Step {
  const { prompt, ...rest } = s;
  return { ...rest, prompts: [prompt] };
}

// ---------- Process 1–4: Rewrite peer feedback (review_chain) ----------
const ORIGINAL_FEEDBACK =
  "Alex could improve his presentation skills. He has too much text on his slides. His presentation meanders from topic to topic without a clear structure. He also does not engage with his audience when he presents.";

export function reviewChain(): Chain {
  return {
    id: "review_chain",
    title: "Rewrite peer feedback",
    description:
      "Extract presentation problems from a feedback paragraph, ideate one suggestion per problem, and compose a friendly paragraph.",
    layers: [
      layer("original_feedback", "Original feedback", "text", "artifact", ORIGINAL_FEEDBACK),
      layer("problems", "Problems", "list"),
      layer("suggestions", "Suggestions", "list"),
      layer("friendly_review", "Friendly review", "text"),
    ],
    steps: [
      step({
        id: "extract_problems", name: "Extract problems", op: "extract",
        inputs: ["original_feedback"], output: "problems", outputKind: "list",
        prompt:
          "Given the peer feedback below about a presenter, extract each individual presentation problem it mentions as a short phrase.\n\nFeedback:\n{{original_feedback}}",
      }),
      step({
        id: "ideation", name: "Ideate suggestions", op: "generate",
        inputs: ["problems"], output: "suggestions", outputKind: "text", eachOver: "problems",
        prompt:
          "A presenter has this problem: {{problems}}\nWrite one short, concrete, actionable suggestion to address it (one sentence).",
      }),
      step({
        id: "compose_review", name: "Compose friendly paragraph", op: "compose",
        inputs: ["problems", "suggestions"], output: "friendly_review", outputKind: "text",
        prompt:
          "Write one friendly, encouraging paragraph of peer feedback addressed directly to the presenter (use \"you\"). Cover every problem and its matching suggestion. Start with something positive.\n\nProblems:\n{{problems}}\n\nSuggestions (aligned with problems):\n{{suggestions}}",
      }),
    ],
  };
}

// ---------- Process 5: Create travel flashcards ----------
export function flashcardChain(): Chain {
  return {
    id: "flashcard_chain",
    title: "Create travel flashcards",
    description: "From a city to visit, propose conversation topics, write English examples per topic, and translate each to French.",
    resultView: "flashcards",
    layers: [
      layer("city", "City to visit", "text", "instruction", "Paris"),
      layer("interaction_types", "Interaction types", "list"),
      layer("english_examples", "English examples", "list"),
      layer("french_examples", "French examples", "list"),
    ],
    steps: [
      step({
        id: "propose_topics", name: "Propose interaction types", op: "generate",
        inputs: ["city"], output: "interaction_types", outputKind: "list",
        prompt:
          "I am a tourist visiting {{city}}. List 5 everyday situations in which I will need to talk to locals (e.g. ordering at a café). Short phrases only.",
      }),
      step({
        id: "write_examples", name: "Write English examples", op: "generate",
        inputs: ["interaction_types", "city"], output: "english_examples", outputKind: "list", eachOver: "interaction_types",
        prompt:
          "A tourist in {{city}} is in this situation: {{interaction_types}}\nWrite 2 short, useful English sentences the tourist might say.",
      }),
      step({
        id: "translate_french", name: "Translate to French", op: "translate",
        inputs: ["english_examples"], output: "french_examples", outputKind: "text", eachOver: "english_examples",
        prompt: "Translate this sentence into natural, polite French:\n{{english_examples}}",
      }),
    ],
  };
}

// ---------- Process 6: Generate metaphors (tutorial chain) ----------
export function metaphorChain(): Chain {
  return {
    id: "metaphor_chain",
    title: "Generate metaphors",
    description: "Given a concept, propose distinctive traits, then write a metaphor for each trait.",
    resultView: "metaphors",
    layers: [
      layer("concept", "Concept", "text", "instruction", "time"),
      layer("traits", "Traits", "list"),
      layer("metaphors", "Metaphors", "list"),
    ],
    steps: [
      step({
        id: "propose_traits", name: "Propose traits", op: "generate",
        inputs: ["concept"], output: "traits", outputKind: "list",
        prompt: "List 3 distinctive traits of the concept \"{{concept}}\". Each trait is a short phrase.",
      }),
      step({
        id: "write_metaphor", name: "Write metaphor per trait", op: "generate",
        inputs: ["traits", "concept"], output: "metaphors", outputKind: "text", eachOver: "traits",
        prompt: "Write one vivid metaphor for \"{{concept}}\" that expresses this trait: {{traits}}\nOne sentence of the form \"{{concept}} is …\".",
      }),
    ],
  };
}

// ---------- Process 7: Debug a Vega-Lite specification ----------
const VEGA_SPEC = JSON.stringify(
  {
    $schema: "https://vega.github.io/schema/vega-lite/v5.json",
    data: {
      values: [
        { country: "Norway", gdp: 482 }, { country: "Chile", gdp: 301 }, { country: "Kenya", gdp: 113 },
        { country: "Japan", gdp: 4231 }, { country: "Peru", gdp: 242 },
      ],
    },
    mark: "line",
    encoding: {
      x: { field: "country", type: "quantitative" },
      y: { field: "gdp", type: "nominal" },
      color: { field: "gdp", type: "quantitative", scale: { scheme: "rainbow" } },
    },
  },
  null,
  2,
);

const VEGA_RULES = [
  "Categorical fields must be encoded with type nominal or ordinal, not quantitative.",
  "Numeric measures must be encoded with type quantitative.",
  "Line marks should only be used when the x axis is ordered (temporal or ordinal).",
  "Bar charts of a quantitative measure should start the axis at zero.",
  "Avoid rainbow color schemes; use a perceptually uniform scheme.",
  "Do not encode the same field redundantly with color unless it adds meaning.",
  "Charts should have a title.",
  "Pie charts should have at most 6 slices.",
  "Maps should use an equal-area projection for choropleths.",
];

export function vegaChain(): Chain {
  return {
    id: "vega_chain",
    title: "Debug a Vega-Lite specification",
    description: "Restate a Vega-Lite spec in words, extract the rules that apply, check for violations, and rewrite the spec.",
    resultView: "vega",
    layers: [
      layer("vegalite_spec", "Vega-Lite spec", "code", "artifact", VEGA_SPEC),
      layer("visualization_constraints", "Visualization rules", "list", "instruction", VEGA_RULES),
      layer("visualization_description", "Description", "text"),
      layer("relevant_constraints", "Relevant rules", "list", "instruction"),
      layer("validation", "Validation", "text", "evaluation"),
    ],
    steps: [
      step({
        id: "describe_spec", name: "Describe spec", op: "translate",
        inputs: ["vegalite_spec"], output: "visualization_description", outputKind: "text",
        prompt:
          "Describe in plain English what chart this Vega-Lite specification draws: mark type, which field goes on which channel and with which data type, scales, and title.\n\n{{vegalite_spec}}",
      }),
      step({
        id: "extract_rules", name: "Extract relevant rules", op: "extract",
        inputs: ["visualization_description", "visualization_constraints"], output: "relevant_constraints",
        outputKind: "subset", subsetOf: "visualization_constraints",
        prompt:
          "Chart description:\n{{visualization_description}}\n\nNumbered visualization rules:\n{{visualization_constraints}}\n\nSelect the rules that are relevant to this kind of chart (whether or not they are violated).",
      }),
      step({
        id: "check_rules", name: "Check violations", op: "evaluate",
        inputs: ["vegalite_spec", "visualization_description", "relevant_constraints"], output: "validation", outputKind: "text",
        prompt:
          "Check the Vega-Lite specification against each rule. For every rule, say whether it is violated and, if so, the concrete repair to the spec. Use one line per rule: \"Rule N — OK\" or \"Rule N — VIOLATED: <repair>\".\n\nSpec:\n{{vegalite_spec}}\n\nDescription:\n{{visualization_description}}\n\nRules:\n{{relevant_constraints}}",
      }),
      step({
        id: "repair_spec", name: "Rewrite spec", op: "modify",
        inputs: ["vegalite_spec", "validation"], output: "vegalite_spec", outputKind: "json",
        prompt:
          "Rewrite this Vega-Lite v5 specification to apply every repair listed in the validation. Keep the data unchanged.\n\nSpec:\n{{vegalite_spec}}\n\nValidation:\n{{validation}}",
      }),
    ],
  };
}

export const PRESETS: { id: string; make: () => Chain }[] = [
  { id: "review_chain", make: reviewChain },
  { id: "flashcard_chain", make: flashcardChain },
  { id: "metaphor_chain", make: metaphorChain },
  { id: "vega_chain", make: vegaChain },
];

// ---------- Processes 8–9: shorthand assistant prompts ----------
export const ASSISTANT_PROMPTS = {
  assign:
    "Decide whether the text below is SHORTHAND (it contains abbreviations, dropped vowels, or telegraphic notes that need expanding, e.g. \"mtg w/ js tmrw re budg\") or a PHRASE (readable words that just need finishing into a sentence).\n\nText: {{entered_text}}",
  expand:
    "The text below is shorthand. Propose 4 different plausible full-English expansions of it. Each must cover all of the shorthand and read as natural English.\n\nShorthand: {{entered_text}}",
  complete:
    "The text below is the start of a phrase. Propose 4 different natural full-sentence completions that begin with it.\n\nPhrase: {{entered_text}}",
};
