// Processes 4, 5 and 6: human edits on the composed report.
import { composeReport } from './report.js';
import { specFromNarrative, applyChartEdit } from './chartspec.js';
import { executeSpec, renderChart } from './charts.js';
import { model3GenerateCaptions, valuesOf } from './pipeline.js';

const cloneContent = (c) => ({ ...c, sections: c.sections.map((s) => ({ ...s })) });

/** P4: (r24 + r25*) -> [human modify] -> r25_2* -> [tool_5 compose] -> r29 */
export function process4Layout(current, r25_2, versionId) {
  const known = new Map(current.layout.map((b) => [b.blockId, b]));
  const clean = r25_2.filter((b) => known.has(b.blockId)).map((b, i) => ({
    ...known.get(b.blockId),
    order: Number.isFinite(b.order) ? b.order : i,
    width: b.width === 'half' ? 'half' : 'full',
    visible: b.visible !== false,
  }));
  for (const [id, b] of known) if (!clean.some((c) => c.blockId === id)) clean.push(b);
  return composeReport(current.report.content, clean, current.report.template, versionId);
}

/** P5: r18 -> [human modify] -> r18_2 -> [tool_5 extract] r30 -> [tool_5 execute] r31 -> [tool_5 translate] r32 -> [model_3 generate]~ r33 -> [tool_5 compose] r34 */
export async function process5Narrative(current, r11, edits, versionId, emit = () => {}) {
  const content = cloneContent(current.report.content);
  const values = valuesOf(r11);
  const r18_2 = edits.filter((e) => content.sections.some((s) => s.id === e.sectionId) && typeof e.narrative === 'string' && e.narrative.trim());
  if (!r18_2.length) throw new Error('no edited narrative received');
  emit('tool_5-extract', 'running');
  const r30 = r18_2.map((e) => {
    const sec = content.sections.find((s) => s.id === e.sectionId);
    const { spec, reasons, warnings } = specFromNarrative(e.narrative, sec.spec, r11.columns, values);
    return { ...spec, reasons, warnings };
  });
  emit('tool_5-extract', 'done', r30);
  const r31 = r30.map((s) => ({ sectionId: s.sectionId, ...executeSpec(s, r11) }));
  emit('tool_5-execute', 'done');
  const r32 = r30.map((s, i) => ({ sectionId: s.sectionId, svg: renderChart(s, r31[i], current.report.template) }));
  emit('tool_5-translate', 'done');
  emit('model_3-generate-captions', 'running');
  const r33 = await model3GenerateCaptions(r30.map((s, i) => ({ sectionId: s.sectionId, narrative: r18_2[i].narrative, spec: s, data: r31[i] })), current.report.template.tone);
  emit('model_3-generate-captions', 'done', r33);
  r18_2.forEach((e, i) => {
    const sec = content.sections.find((s) => s.id === e.sectionId);
    Object.assign(sec, { narrative: e.narrative.trim(), spec: r30[i], chartData: r31[i], chartSvg: r32[i].svg, caption: r33[e.sectionId], captionStale: false });
  });
  const out = composeReport(content, current.layout, current.report.template, versionId);
  return { ...out, r30, r33 };
}

/** P6: r20 -> [human modify] -> r20_2 + r35 -> [tool_5 execute] r36 -> [tool_5 translate] r37 -> [tool_5 compose] r38 */
export function process6Chart(current, r11, sectionId, changes, versionId) {
  const content = cloneContent(current.report.content);
  const sec = content.sections.find((s) => s.id === sectionId);
  if (!sec) throw new Error(`unknown section ${sectionId}`);
  const { spec: r20_2, r35 } = applyChartEdit(sec.spec, changes, r11.columns, valuesOf(r11));
  const r36 = executeSpec(r20_2, r11);
  const r37 = renderChart(r20_2, r36, current.report.template);
  Object.assign(sec, { spec: r20_2, chartData: { sectionId, ...r36 }, chartSvg: r37, captionStale: true });
  const out = composeReport(content, current.layout, current.report.template, versionId);
  return { ...out, r20_2, r35 };
}
