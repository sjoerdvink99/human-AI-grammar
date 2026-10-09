// Generation pipeline shared by processes 1, 5 and 7:
// model_2 generate~ -> tool_3 extract -> (tool_1 translate is the SaliencyView) -> tool_1 compose/expand.
import type { VersionKind, VersionRecord } from "../../shared/types";
import { api } from "./api";
import { tool3Extract } from "./tool3";

export interface GenerationRequest {
  prompt: string;
  kind: Exclude<VersionKind, "inpaint">;
  parentId: string | null;
  initialPrompt?: string;
  attentionFactors?: Record<number, number>;
  onStage?: (stage: string) => void;
}

export async function runGenerationPipeline(r: GenerationRequest): Promise<VersionRecord> {
  r.onStage?.("model_2 is generating the image…");
  const out = await api.generate(r.prompt, r.attentionFactors);
  r.onStage?.("tool_3 is extracting attention explanations…");
  const { attentionMaps, tokenSaliency } = await tool3Extract(out.svg, out.crossAttention);
  r.onStage?.("recording version…");
  return api.recordVersion({
    parentId: r.parentId,
    kind: r.kind,
    prompt: r.prompt,
    initialPrompt: r.initialPrompt,
    tokens: out.tokens,
    svg: out.svg,
    crossAttention: out.crossAttention,
    attentionMaps,
    tokenSaliency,
    attentionFactors: r.attentionFactors,
  });
}

/** The version whose explanations apply to a version (inpainted versions keep their source's explanations). */
export function explanationSource(versions: VersionRecord[], v: VersionRecord | null): VersionRecord | null {
  let cur = v;
  while (cur && !cur.attentionMaps) cur = versions.find((x) => x.id === cur!.parentId) ?? null;
  return cur;
}
