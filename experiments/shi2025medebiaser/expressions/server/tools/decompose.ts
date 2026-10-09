// [tool decompose] images -> training_images + validation_images + test_images (seeded shuffle)
import type { Split, TrainingConfig } from '../../shared/types.ts';
import { mulberry32 } from '../ml/classifier.ts';

export function decomposeDataset(imageIds: string[], config: Pick<TrainingConfig, 'trainFraction' | 'valFraction' | 'seed'>): Split {
  const { trainFraction: tf, valFraction: vf } = config;
  if (!(tf > 0 && vf >= 0 && tf + vf < 1)) throw new Error('trainFraction + valFraction must be below 1 (the rest is the test split)');
  const rand = mulberry32(config.seed);
  const ids = [...imageIds];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const nTrain = Math.round(ids.length * tf);
  const nVal = Math.round(ids.length * vf);
  return { train: ids.slice(0, nTrain), val: ids.slice(nTrain, nTrain + nVal), test: ids.slice(nTrain + nVal) };
}
