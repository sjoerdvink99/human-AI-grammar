import * as tf from '@tensorflow/tfjs';
import '@tensorflow/tfjs-backend-webgpu';
import type { GeneratorInfo } from '../state/types';
import type { GeneratorHandle, GeneratorProvider, TrainRequest } from './provider';

/*
 * (generator: artifact numeric) — a convolutional encoder–decoder with skip
 * connections, trained from scratch on a single image. Its input is a fixed
 * random noise tensor; its weights are the only thing that changes. Pixels with
 * loss weight 0 are never seen by the loss, so the network fills them from the
 * structure it learned on the rest of the image.
 */

const INPUT_CHANNELS = 32;
const DOWN_CHANNELS = [16, 32, 64, 128];
const SKIP_CHANNELS = 4;
const INITIAL_LR = 0.01;
const FINETUNE_LR = 0.005;
/** Std of the noise added to the input each iteration (regularizes training). */
const INPUT_NOISE_STD = 0.03;
const PREVIEW_EVERY = 25;
const USE_BN = true;
/** Input-noise perturbations are drawn from a precomputed pool (random generation runs on the CPU in tfjs). */
const NOISE_POOL = 8;

class TfGenerator implements GeneratorHandle {
  version = 0;
  iterations = 0;
  lossHistory: number[] = [];
  constructor(
    readonly width: number,
    readonly height: number,
    readonly model: tf.LayersModel,
    readonly z: tf.Tensor4D,
    readonly noisePool: tf.Tensor4D[],
  ) {}
  info(): GeneratorInfo {
    return {
      version: this.version,
      parameters: this.model.countParams(),
      iterations: this.iterations,
      lossHistory: this.lossHistory.slice(),
    };
  }
  dispose() {
    this.model.dispose();
    this.z.dispose();
    this.noisePool.forEach((t) => t.dispose());
  }
}

let current: TfGenerator | null = null;

// Debug hook for profiling in development builds.
if (import.meta.env.DEV) (globalThis as unknown as { tf: typeof tf }).tf = tf;

function convBlock(x: tf.SymbolicTensor, filters: number, kernel: number, strides = 1): tf.SymbolicTensor {
  // 1x1 convolutions are dense layers over the channel axis: their gradients are matmuls,
  // which are far faster in tfjs than the generic filter-gradient kernel.
  let y = (
    kernel === 1 && strides === 1
      ? tf.layers.dense({ units: filters, kernelInitializer: 'heNormal' })
      : tf.layers.conv2d({ filters, kernelSize: kernel, strides, padding: 'same', kernelInitializer: 'heNormal' })
  ).apply(x) as tf.SymbolicTensor;
  if (USE_BN) y = tf.layers.batchNormalization().apply(y) as tf.SymbolicTensor;
  return tf.layers.leakyReLU({ alpha: 0.2 }).apply(y) as tf.SymbolicTensor;
}

function buildModel(width: number, height: number): tf.LayersModel {
  const input = tf.input({ shape: [height, width, INPUT_CHANNELS] });
  const skips: tf.SymbolicTensor[] = [];
  let x: tf.SymbolicTensor = input;
  for (const ch of DOWN_CHANNELS) {
    skips.push(convBlock(x, SKIP_CHANNELS, 1));
    x = convBlock(x, ch, 3, 2);
    x = convBlock(x, ch, 3);
  }
  for (let i = DOWN_CHANNELS.length - 1; i >= 0; i--) {
    x = tf.layers.upSampling2d({ size: [2, 2], interpolation: 'bilinear' }).apply(x) as tf.SymbolicTensor;
    x = tf.layers.concatenate().apply([x, skips[i]]) as tf.SymbolicTensor;
    x = convBlock(x, DOWN_CHANNELS[i], 3);
    x = convBlock(x, DOWN_CHANNELS[i], 1);
  }
  const out = tf.layers.dense({ units: 3, activation: 'sigmoid' }).apply(x) as tf.SymbolicTensor;
  return tf.model({ inputs: input, outputs: out });
}

function forward(g: TfGenerator, input: tf.Tensor4D): tf.Tensor4D {
  // Batch statistics are used in training and translation alike (batch size 1).
  return g.model.apply(input, { training: true }) as tf.Tensor4D;
}

async function translate(handle: GeneratorHandle): Promise<ImageData> {
  const g = handle as TfGenerator;
  const out = tf.tidy(() => forward(g, g.z).squeeze([0]).mul(255).clipByValue(0, 255)) as tf.Tensor3D;
  const values = await out.data();
  out.dispose();
  const rgba = new Uint8ClampedArray(g.width * g.height * 4);
  for (let p = 0; p < g.width * g.height; p++) {
    rgba[p * 4] = values[p * 3];
    rgba[p * 4 + 1] = values[p * 3 + 1];
    rgba[p * 4 + 2] = values[p * 3 + 2];
    rgba[p * 4 + 3] = 255;
  }
  return new ImageData(rgba, g.width, g.height);
}

async function train(handle: GeneratorHandle, req: TrainRequest): Promise<GeneratorInfo> {
  const g = handle as TfGenerator;
  const { width: W, height: H } = g;
  if (req.target.width !== W || req.target.height !== H) throw new Error('Target size does not match generator');
  const iterations = Math.max(1, Math.floor(req.iterations));
  const weightSum = req.weights.reduce((a, b) => a + b, 0) * 3;
  if (weightSum === 0) throw new Error('Nothing to learn from: the mask covers the whole image.');

  const target = tf.tidy(() => tf.browser.fromPixels(req.target).toFloat().div(255).expandDims(0)) as tf.Tensor4D;
  const weights = tf.tensor4d(req.weights, [1, H, W, 1]);
  const optimizer = tf.train.adam(g.iterations === 0 ? INITIAL_LR : FINETUNE_LR);
  const varList = g.model.trainableWeights.map((w) => (w as unknown as { val: tf.Variable }).val);

  try {
    for (let i = 1; i <= iterations; i++) {
      if (req.signal?.aborted) break;
      const cost = optimizer.minimize(
        () =>
          tf.tidy(() => {
            const k = Math.floor(Math.random() * g.noisePool.length);
            const sign = Math.random() < 0.5 ? -1 : 1;
            const zin = g.z.add(g.noisePool[k].mul(sign)) as tf.Tensor4D;
            return forward(g, zin).sub(target).square().mul(weights).sum().div(weightSum) as tf.Scalar;
          }),
        true,
        varList,
      )!;
      const loss = (await cost.data())[0];
      cost.dispose();
      g.iterations++;
      g.lossHistory.push(loss);
      const preview = i % PREVIEW_EVERY === 0 || i === iterations ? await translate(g) : undefined;
      req.onProgress?.({ iteration: i, total: iterations, loss, preview });
      if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    target.dispose();
    weights.dispose();
    optimizer.dispose();
  }
  g.version++;
  return g.info();
}

let backendReady: Promise<void> | null = null;
/** Prefers WebGPU (much faster training), falls back to WebGL, then CPU. */
function initBackend(): Promise<void> {
  backendReady ??= (async () => {
    const wanted = new URLSearchParams(location.search).get('backend');
    for (const b of wanted ? [wanted] : ['webgpu', 'webgl', 'cpu']) {
      try {
        if (await tf.setBackend(b)) break;
      } catch {
        /* try next */
      }
    }
    await tf.ready();
  })();
  return backendReady;
}

export const tfjsGeneratorProvider: GeneratorProvider = {
  name: `TensorFlow.js generator (${DOWN_CHANNELS.join('-')} skip net)`,
  async create(width, height) {
    await initBackend();
    current?.dispose();
    const model = buildModel(width, height);
    const z = tf.randomUniform([1, height, width, INPUT_CHANNELS], 0, 0.1) as tf.Tensor4D;
    const pool = Array.from({ length: NOISE_POOL }, () =>
      tf.randomNormal([1, height, width, INPUT_CHANNELS], 0, INPUT_NOISE_STD) as tf.Tensor4D,
    );
    current = new TfGenerator(width, height, model, z, pool);
    return current;
  },
  train,
  translate,
  snapshot(handle) {
    return (handle as TfGenerator).model.getWeights().map((t) => tf.keep(t.clone()));
  },
  restore(handle, snap, info) {
    const g = handle as TfGenerator;
    g.model.setWeights(snap as tf.Tensor[]);
    g.version = info.version;
    g.iterations = info.iterations;
    g.lossHistory = info.lossHistory.slice();
  },
  disposeSnapshot(snap) {
    (snap as tf.Tensor[]).forEach((t) => t.dispose());
  },
};

export function backendName(): string {
  return tf.getBackend() ?? 'initialising';
}
