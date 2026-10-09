// P7 [tool translate]: r8_3 (artifact graph) -> r21 (artifact formal).
// Emits a self-contained Python module that applies the rubric with an LLM.
import { renderRubric } from "./rubric";
import type { Rule } from "./types";

function pyStr(s: string): string {
  return JSON.stringify(s); // JSON string literals are valid Python string literals
}

function pyRule(r: Rule, depth: number): string {
  const pad = "    ".repeat(depth);
  const kids = r.children.length
    ? `[\n${r.children.map((c) => pyRule(c, depth + 2)).join(",\n")},\n${pad}    ]`
    : "[]";
  return (
    `${pad}{\n` +
    `${pad}    "id": ${pyStr(r.id)},\n` +
    `${pad}    "criterion": ${pyStr(r.criterion)},\n` +
    `${pad}    "label": ${pyStr(r.label)},\n` +
    `${pad}    "children": ${kids},\n` +
    `${pad}}`
  );
}

export function translateRubric(rules: Rule[], labels: string[], version: number): string {
  const rulesPy = rules.length ? `[\n${rules.map((r) => pyRule(r, 1)).join(",\n")},\n]` : "[]";
  return `"""Labeling function generated from rubric v${version}.

Requires: pip install anthropic  (and ANTHROPIC_API_KEY in the environment)
"""
import json
import anthropic

LABELS = ${JSON.stringify(labels)}

RUBRIC = ${rulesPy}

RUBRIC_TEXT = ${pyStr(renderRubric(rules))}


def build_prompt(text: str) -> str:
    return (
        f"Allowed labels: {', '.join(LABELS)}\\n\\n"
        "Labeling rubric. Apply the rules in order; a refinement overrides its parent when it applies.\\n"
        f"{RUBRIC_TEXT}\\n\\n"
        f"Item to label:\\n{text}\\n\\n"
        'Reply with JSON: {"rationale": str, "label": one of the allowed labels}'
    )


def classify(text: str, client: anthropic.Anthropic | None = None, model: str = "claude-sonnet-5-5") -> dict:
    client = client or anthropic.Anthropic()
    msg = client.messages.create(
        model=model,
        max_tokens=400,
        messages=[{"role": "user", "content": build_prompt(text)}],
    )
    raw = msg.content[0].text
    result = json.loads(raw[raw.index("{"): raw.rindex("}") + 1])
    if result.get("label") not in LABELS:
        raise ValueError(f"label outside label set: {result.get('label')}")
    return result


if __name__ == "__main__":
    import sys
    print(json.dumps(classify(" ".join(sys.argv[1:]) or "example text"), indent=2))
`;
}
