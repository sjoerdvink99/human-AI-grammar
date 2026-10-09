import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tool1Extract, parseJson, sanitizeSvg, validateVector } from '../server/tools.js';
import { routes } from '../server/server.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('tool_1 extract is deterministic and complete', () => {
  const now = new Date(2026, 11, 20, 19, 0);
  const c = tool1Extract('Paint something cozy and blue for tonight', { now });
  assert.equal(c.season, 'winter');
  assert.equal(c.time_of_day, 'evening');
  assert.equal(c.holiday.name, 'Christmas Eve');
  assert.deepEqual(c.moods, ['cozy']);
  assert.deepEqual(c.colors, ['blue']);
  assert.deepEqual(tool1Extract('x', { now }), tool1Extract('x', { now }));
  const p = tool1Extract('x', { now, photo: { width: 10, height: 5, avg_color: [255, 255, 255] } });
  assert.equal(p.photo.orientation, 'landscape');
  assert.equal(p.photo.tone, 'bright');
});

test('validators', () => {
  assert.deepEqual(parseJson('sure! ```json\n{"a":[1,"}"]}\n```'), { a: [1, '}'] });
  assert.deepEqual(validateVector({ a: 2, b: 'x' }, { a: 1, b: 2, c: 3 }), { a: 1, b: 0, c: 0 });
  const s = sanitizeSvg('<svg onload="x()"><script>bad()</script><image href="http://evil"/><use href="#a"/></svg>');
  assert.ok(!/script|onload|evil/.test(s));
  assert.ok(s.includes('href="#a"'));
});

test('every process runs end to end (mock provider)', async () => {
  // P1
  const request = 'something calm for a winter evening';
  const { context } = await routes['p1/tool1_extract']({ request });
  const v = await routes['p1/model1_assign']({ request, context });
  const sel = await routes['p1/model1_select']({ request, context, ...v });
  assert.ok(sel.selected_context.request_text);
  assert.ok(sel.alternate_context);
  const { themes } = await routes['p1/model2_generate']({ selected_context: sel.selected_context, alternate_context: sel.alternate_context });
  assert.ok(themes.length >= 3);
  // P2
  const { topic_idea } = await routes['p2/model2_expand']({ topic: themes[0] });
  const { image_ideation } = await routes['p2/model3_expand']({ topic_idea });
  const pr = await routes['p2/model4_translate']({ image_ideation, paint_request: 'watercolour' });
  const { image } = await routes['p2/model6_generate'](pr);
  const { image_caption } = await routes['p2/model8_translate']({ image_id: image.id });
  assert.ok(image_caption);
  // P3 loop
  const { revision_idea } = await routes['p3/model3_expand']({ image_id: image.id, edit_instruction: 'make the moon pink' });
  const { editing_model } = await routes['p3/model4_select']({ revision_idea });
  const { edit_prompt } = await routes['p3/model4_translate']({ revision_idea, editing_model });
  const { image: img2 } = await routes['p3/model7_modify']({ image_id: image.id, editing_model, edit_prompt });
  assert.equal(img2.versions.length, 2);
  const { image: img3 } = await routes['p3/revert']({ image_id: image.id, version: 1 });
  assert.equal(img3.versions.at(-1).svg, img3.versions[0].svg);
  // P4
  const { suggestions } = await routes['p4/model3_generate']({ image_id: image.id, image_caption, advice_request: 'how to improve?' });
  assert.ok(suggestions.length);
  // P5
  const { photo } = await routes['p5/upload']({ data_url: PNG });
  const photo_request = 'make it dreamy';
  const { context: context_2 } = await routes['p5/tool1_extract']({ photo, photo_request, photo_stats: { width: 1, height: 1, avg_color: [1, 2, 3] } });
  const { photo_description } = await routes['p5/model8_translate']({ photo });
  const v2 = await routes['p5/model1_assign']({ photo_request, context: context_2, photo_description });
  const sel2 = await routes['p5/model1_select']({ photo_request, context: context_2, ...v2, photo_description });
  assert.equal(sel2.alternate_context, undefined);
  const { photo_suggestions } = await routes['p5/model2_generate']({ selected_context: sel2.selected_context, photo_description });
  const { photo_ideation } = await routes['p5/model3_expand']({ photo, photo_topic: photo_suggestions[0] });
  const { editing_model: pem } = await routes['p5/model4_select']({ photo_ideation });
  const { photo_edit_prompt } = await routes['p5/model4_translate']({ photo_ideation, photo_editing_model: pem });
  const { photo_edit } = await routes['p5/model7_modify']({ photo, width: 1, height: 1, photo_editing_model: pem, photo_edit_prompt });
  assert.ok(photo_edit.svg.includes('data:image/png;base64'));
  // P6
  const { preferences } = await routes['p6/model5_extract']({});
  assert.ok(Array.isArray(preferences.styles));
  // P7
  const future_request = 'for the weekend';
  const f = await routes['p7/tool1_extract']({ future_request });
  const fs = await routes['p7/model1_select']({ preferences: f.preferences, future_request, future_context: f.future_context });
  const { future_themes } = await routes['p7/model2_generate']({ future_selected_context: fs.future_selected_context });
  const { future_ideation } = await routes['p7/model3_expand']({ preferences: f.preferences, future_topic: future_themes[0] });
  assert.ok(future_ideation);
});
