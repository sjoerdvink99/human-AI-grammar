// Shared generate → evaluate machinery used by processes 1, 9, 10, 11 and 15.
import type { Criterion, DatasetInput, Evaluation, Output, PromptTemplate } from '../shared/types';
import { evaluatePair, generateOutput } from './llm-steps';

export interface Progress {
  done: number;
  total: number;
  phase: string;
}

/** model_1 generate~ for both prompt templates on every input; pushes outputs as they arrive. */
export async function generateAll(args: {
  model: string;
  inputs: DatasetInput[];
  templates: PromptTemplate[];
  outputs: Output[];
  onProgress: () => void;
}) {
  await Promise.all(
    args.inputs.flatMap((input) =>
      args.templates.map(async (t) => {
        let output: Output;
        try {
          output = { inputId: input.id, promptId: t.id, text: await generateOutput(args.model, t, input.text) };
        } catch (err) {
          output = { inputId: input.id, promptId: t.id, text: '', error: (err as Error).message };
        }
        args.outputs.push(output);
        args.onProgress();
      }),
    ),
  );
}

/** model_2 / model_4 evaluate~ for every pair × trial; pushes evaluations as they arrive. */
export async function evaluateAll(args: {
  model: string;
  task: string;
  inputs: DatasetInput[];
  outputs: Output[];
  criteria: Criterion[];
  trials: number;
  sink: Evaluation[];
  errors: string[];
  onProgress: () => void;
}) {
  await Promise.all(
    args.inputs.flatMap((input) => {
      const a = args.outputs.find((o) => o.inputId === input.id && o.promptId === 'A');
      const b = args.outputs.find((o) => o.inputId === input.id && o.promptId === 'B');
      return Array.from({ length: args.trials }, async (_, trial) => {
        try {
          if (!a?.text || !b?.text) throw new Error('missing output');
          const evals = await evaluatePair({
            model: args.model,
            task: args.task,
            inputId: input.id,
            input: input.text,
            outputA: a.text,
            outputB: b.text,
            criteria: args.criteria,
            trial,
          });
          args.sink.push(...evals);
        } catch (err) {
          args.errors.push(`${input.id} trial ${trial + 1}: ${(err as Error).message}`);
        }
        args.onProgress();
      });
    }),
  );
}
