import type { TrainingPair, VaeWeights } from "../shared/types.ts";
import { gridToDigits, resample } from "../shared/grid.ts";
import { clampWeights, decoderLoss, type DecoderParams } from "../shared/modifiedVae.ts";
import { callModelJson } from "./llm.ts";

/**
 * Process 1: (modified_vae_1 + training_images_1* + reference_heightfields_1*) -> [model train] -> vae_weights_1
 * The model studies the paired examples and fits the decoder weights; code scores each epoch's
 * proposal on the training pairs and feeds the loss back for the next epoch. Best weights win.
 */
export async function trainVae(modifiedVae: string, pairs: TrainingPair[], epochs = 2): Promise<VaeWeights> {
  if (pairs.length < 1) throw new Error("need at least one training pair");
  const examples = pairs
    .map((p) => `### ${p.name}\nTEXTURE luminance 16x16 (0 dark .. 9 bright):\n${gridToDigits(resample(p.texture, 16)).join("\n")}\nREFERENCE heightfield 16x16 (0 low .. 9 high):\n${gridToDigits(resample(p.height, 16)).join("\n")}`)
    .join("\n\n");

  let best: { p: DecoderParams; loss: number; rationale: string } | null = null;
  const history: string[] = [];
  for (let epoch = 1; epoch <= epochs; epoch++) {
    const prompt = `You are training the decoder head of an image-to-heightfield model used to turn texture photos into tactile surface relief for 3D printing.

MODEL SPECIFICATION:
${modifiedVae}

TRAINING PAIRS (texture image -> reference heightfield):
${examples}

${history.length ? `PREVIOUS EPOCHS (lower loss is better):\n${history.join("\n")}\n\nImprove on the best weights.` : "Propose initial weights."}

Choose decoder weights that make the decoder output match the reference heightfields across all pairs as closely as possible (mean squared error on 0..1 values). Stay within the stated ranges. Do not use tools; the training code scores your proposal on the pairs and reports the loss back to you in the next epoch.
Reply with only JSON: {"w_lum":n,"w_edge":n,"w_local":n,"blur_radius":n,"contrast":n,"bias":n,"gamma":n,"rationale":"one or two sentences"}`;
    const proposal = await callModelJson({ op: `train epoch ${epoch}`, prompt }, (raw) => {
      const r = raw as Record<string, unknown>;
      return { p: clampWeights(r), rationale: String(r.rationale ?? "") };
    });
    const loss = decoderLoss(pairs, proposal.p);
    history.push(`epoch ${epoch}: ${JSON.stringify(proposal.p)} loss=${loss.toFixed(4)}`);
    if (!best || loss < best.loss) best = { ...proposal, loss };
  }
  return { ...best!.p, loss: best!.loss, epochs, trained_at: new Date().toISOString(), rationale: best!.rationale };
}
