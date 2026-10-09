// [tool train] training images + labels + model choice/config (+ masks) -> classifier
import type { EpochLog, ModelChoice, TrainingConfig } from '../../shared/types.ts';
import {
  Adam,
  backward,
  bceLoss,
  cloneWeights,
  initClassifier,
  mulberry32,
  zeroGrads,
  type AttentionTarget,
  type ClassifierWeights,
} from '../ml/classifier.ts';

export interface TrainInput {
  arch: ModelChoice;
  labelCount: number;
  config: TrainingConfig;
  trainIds: string[];
  valIds: string[];
  patches: (id: string) => Float32Array;
  labels: (id: string) => number[];
  /** attention targets from annotation_masks or accepted_masks */
  targets?: Map<string, AttentionTarget[]>;
  init?: ClassifierWeights;
  onEpoch?: (log: EpochLog, epochs: number) => void;
}

export interface TrainOutput {
  weights: ClassifierWeights;
  history: EpochLog[];
  bestEpoch: number;
}

const tick = () => new Promise<void>((r) => setImmediate(r));

export async function trainClassifier(input: TrainInput): Promise<TrainOutput> {
  const { config } = input;
  const w = input.init ? cloneWeights(input.init) : initClassifier(input.arch, input.labelCount, config.seed);
  const params = [w.W1, w.b1, w.W2, w.b2];
  const opt = new Adam(params, config.learningRate);
  const rand = mulberry32(config.seed + 17);
  const history: EpochLog[] = [];
  let best = { loss: Infinity, weights: cloneWeights(w), epoch: 0 };
  const ids = [...input.trainIds];
  const bs = Math.max(1, Math.floor(config.batchSize));

  for (let epoch = 1; epoch <= config.epochs; epoch++) {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    let tl = 0;
    let al = 0;
    for (let b = 0; b < ids.length; b += bs) {
      const batch = ids.slice(b, b + bs);
      const g = zeroGrads(w);
      for (const id of batch) {
        const [l, a] = backward(w, input.patches(id), input.labels(id), input.targets?.get(id) ?? [], config.attentionWeight, g);
        tl += l;
        al += a;
      }
      opt.step([g.W1, g.b1, g.W2, g.b2], 1 / batch.length);
      await tick();
    }
    const valSet = input.valIds.length ? input.valIds : input.trainIds;
    let vl = 0;
    for (const id of valSet) vl += bceLoss(w, input.patches(id), input.labels(id));
    vl /= Math.max(1, valSet.length);
    const log = { epoch, trainLoss: tl / ids.length, attentionLoss: al / ids.length, valLoss: vl };
    history.push(log);
    // with masks, keep the last epoch so the attention constraint is fully applied; otherwise best val loss
    if (input.targets?.size ? true : vl < best.loss) best = { loss: vl, weights: cloneWeights(w), epoch };
    input.onEpoch?.(log, config.epochs);
  }
  return { weights: best.weights, history, bestEpoch: best.epoch };
}
