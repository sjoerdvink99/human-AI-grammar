import type {
  CellOutputRecord,
  CellRelevance,
  CellSelection,
  Notebook,
  PipelineEvent,
  Slide,
  SlideSettings,
  TitleCandidate,
} from '../../shared/types';
import { newId } from '../../shared/templates';
import { composeCodeGroups, composeTitleCandidates } from '../tools/grouping';
import { assignCellGroups, composeNarrativeBackbone, renderSlide } from '../tools/layout';
import { snapshotCells } from '../tools/refresh';
import { extractMarkdownTitle, matchTemplateTitles } from '../tools/templates';
import { generateBulletPoints, generateGnnTitle, generateT5Title } from './models';

type Emit = (e: PipelineEvent) => void;

async function step<T>(emit: Emit, name: string, fn: () => T | Promise<T>, summarize?: (r: T) => unknown): Promise<T> {
  emit({ step: name, status: 'start' });
  try {
    const r = await fn();
    emit({ step: name, status: 'done', detail: summarize ? summarize(r) : r });
    return r;
  } catch (e) {
    emit({ step: name, status: 'error', message: (e as Error).message });
    throw e;
  }
}

/** Process 2 — Generate an AI-assisted slide. */
export async function generateSlide(
  notebook: Notebook,
  relevance: CellRelevance,
  cellSelection: CellSelection,
  settings: SlideSettings,
  emit: Emit,
): Promise<{ slide: Slide; titleCandidates: TitleCandidate[] }> {
  if (!cellSelection.cellIds.length) throw new Error('Select at least one cell');

  // [tool extract] -> selected_code*, selected_markdown*, selected_outputs*
  const { selectedCode, selectedMarkdown, selectedOutputs } = await step(
    emit,
    'tool extract (selection)',
    () => {
      const chosen = notebook.cells
        .map((c, index) => ({ c, index }))
        .filter(({ c }) => cellSelection.cellIds.includes(c.id));
      const selectedCode = chosen.filter(({ c }) => c.type === 'code').map(({ c, index }) => ({ cellId: c.id, index, code: c.source }));
      const selectedMarkdown = chosen.filter(({ c }) => c.type === 'markdown').map(({ c }) => c.source);
      const selectedOutputs: CellOutputRecord[] = chosen.flatMap(({ c }) =>
        c.outputs.map((output, n) => ({ id: `${c.id}:${n}`, cellId: c.id, output })),
      );
      if (!selectedCode.length) throw new Error('The selection must contain at least one code cell');
      return { selectedCode, selectedMarkdown, selectedOutputs };
    },
    (r) => ({ code: r.selectedCode.length, markdown: r.selectedMarkdown.length, outputs: r.selectedOutputs.length }),
  );

  // [tool match] -> template_titles*
  const templateTitles = await step(emit, 'tool match (template titles)', () =>
    matchTemplateTitles(selectedCode.map((c) => c.code), settings),
  );

  // [tool extract] -> markdown_title
  const markdownTitle = await step(emit, 'tool extract (markdown title)', () => extractMarkdownTitle(selectedMarkdown));

  // [model_1 generate]~ -> gnn_title ; [model_2 generate]~ -> t5_title
  // Both read only the preceding state; they run concurrently. A failure leaves that candidate out.
  const [gnnTitle, t5Title] = await Promise.all([
    step(emit, 'model_1 generate (code-documentation title)', () => generateGnnTitle(selectedCode, relevance)).catch(() => ''),
    step(emit, 'model_2 generate (text-to-text title)', () => generateT5Title(selectedCode, markdownTitle, settings)).catch(() => ''),
  ]);

  // [tool compose] -> title_candidates*
  const titleCandidates = await step(emit, 'tool compose (title candidates)', () =>
    composeTitleCandidates({ template: templateTitles, markdown: markdownTitle, gnn: gnnTitle, t5: t5Title }),
  );

  // [tool compose] -> code_groups*
  const codeGroups = await step(emit, 'tool compose (code groups)', () => composeCodeGroups(selectedCode, relevance, settings));

  // [model_3 generate]~ -> bullet_points*
  const bulletPoints = await step(emit, 'model_3 generate (bullet points)', () => generateBulletPoints(codeGroups, selectedOutputs));

  // [tool assign] -> cell_groups*
  const cellGroups = await step(emit, 'tool assign (cell groups)', () => assignCellGroups(bulletPoints, selectedOutputs));

  // [tool compose] -> narrative_backbone
  const backbone = await step(emit, 'tool compose (narrative backbone)', () => composeNarrativeBackbone(bulletPoints, cellGroups));

  // [tool translate] -> slide
  const rendered = await step(
    emit,
    'tool translate (render slide)',
    () => renderSlide(backbone, bulletPoints, selectedOutputs, titleCandidates),
    (r) => ({ layout: r.layout, elements: r.elements.length }),
  );

  const slide: Slide = {
    id: newId('slide'),
    kind: 'generated',
    version: 1,
    layout: rendered.layout,
    elements: rendered.elements,
    link: { cellSelection, settings, ...snapshotCells(notebook.cells, cellSelection) },
    titleCandidates,
    draft: true,
  };
  return { slide, titleCandidates };
}
