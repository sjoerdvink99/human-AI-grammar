// Before the trip — processes 1 and 2.
import { api, $, esc, withLoading, toast } from './api.js';

export function initSetup(state) {
  $('#travel_preferences').value = state.travel_preferences;
  $('#style_preferences').value = state.style_preferences;
  if (state.interest_questions.length) renderQuestions(state.interest_questions, state.interest_answers);
  if (state.interest_options.objects.length) renderOptions(state.interest_options, state.interest_categories);
  renderCategories(state.interest_categories);
  if (state.writing_examples.length) renderExamples('#writing_examples', state.writing_examples, state.writing_choice, chooseWriting);
  renderInstruction('#writing_style', 'Your writing style', state.writing_style);
  if (state.question_examples.length) renderExamples('#question_examples', state.question_examples, state.question_choice, chooseQuestion);
  renderInstruction('#question_style', 'Your question style', state.question_style);

  // process 1: (travel_preferences_1) -> [model_7 generate]~ -> (interest_questions_1)*
  $('#btn-questions').onclick = async () => {
    const travel_preferences = $('#travel_preferences').value.trim();
    if (!travel_preferences) return toast('Describe your travel preferences first.');
    $('#interest_questions').innerHTML = ''; $('#interest_options').innerHTML = '';
    const { interest_questions } = await withLoading($('#interest_questions'), 'Writing your questionnaire…', () => api('/api/interests/questions', { travel_preferences }));
    renderQuestions(interest_questions, []);
  };
  // process 2: (style_preferences_1) -> [model_7 generate]~ -> (writing_examples_1)*
  $('#btn-writing-examples').onclick = async () => {
    for (const id of ['#writing_examples', '#writing_style', '#question_examples', '#question_style']) $(id).innerHTML = '';
    const { writing_examples } = await withLoading($('#writing_examples'), 'Writing sample passages…', () => api('/api/style/writing-examples', { style_preferences: $('#style_preferences').value.trim() }));
    renderExamples('#writing_examples', writing_examples, null, chooseWriting);
  };
}

function renderQuestions(questions, answers) {
  const el = $('#interest_questions');
  el.innerHTML = '<h4>Questionnaire <small class="muted">(interest_questions)</small></h4>' + questions.map((q, i) =>
    `<div class="q"><label>${esc(q)}</label><textarea rows="2" data-i="${i}">${esc(answers.find((a) => a.question === q)?.answer || '')}</textarea></div>`).join('') +
    '<button id="btn-options" class="primary">Suggest what to watch for</button> <button id="btn-regen-q">Regenerate questions</button>';
  $('#btn-regen-q').onclick = () => $('#btn-questions').click();
  // human specify -> (interest_answers_1) -> [model_7 generate]~ -> (interest_options_1)*
  el.querySelector('#btn-options').onclick = async () => {
    const interest_answers = questions.map((question, i) => ({ question, answer: el.querySelector(`[data-i="${i}"]`).value.trim() }));
    if (interest_answers.every((a) => !a.answer)) return toast('Answer at least one question.');
    $('#interest_options').innerHTML = '';
    const { interest_options } = await withLoading($('#interest_options'), 'Choosing things to watch for…', () => api('/api/interests/options', { interest_answers }));
    renderOptions(interest_options, { objects: [], sounds: [] });
  };
}

// human select: (interest_options_1)* -> (interest_categories_1)*
function renderOptions(options, chosen) {
  const el = $('#interest_options');
  const chip = (kind, v) => `<span class="chip ${chosen[kind].includes(v) ? 'on' : ''}" data-kind="${kind}" data-v="${esc(v)}">${esc(v)}</span>`;
  el.innerHTML = `<h4>What should the glasses watch for? <small class="muted">tap to select</small></h4>
    <label>Visual objects</label><div class="chips">${options.objects.map((v) => chip('objects', v)).join('')}</div>
    <label>Sounds</label><div class="chips">${options.sounds.map((v) => chip('sounds', v)).join('')}</div>
    <button id="btn-save-cats" class="primary">Save interests</button>`;
  el.querySelectorAll('.chip').forEach((c) => (c.onclick = () => c.classList.toggle('on')));
  el.querySelector('#btn-save-cats').onclick = async () => {
    const pick = (k) => [...el.querySelectorAll(`.chip.on[data-kind="${k}"]`)].map((c) => c.dataset.v);
    const { interest_categories } = await api('/api/interests/categories', { objects: pick('objects'), sounds: pick('sounds') });
    renderCategories(interest_categories);
    toast('Interests saved — the glasses will watch for these.');
  };
}

function renderCategories(c) {
  $('#interest_categories').innerHTML = c.objects.length || c.sounds.length
    ? `<b>Watching for:</b> ${esc([...c.objects, ...c.sounds].join(', '))}` : '';
}

function renderExamples(sel, examples, chosenName, onChoose) {
  const el = $(sel);
  const title = sel === '#writing_examples' ? 'Pick the writing style you like' : 'Pick the question style you like';
  el.innerHTML = `<h4>${title}</h4>` + examples.map((e, i) =>
    `<div class="example ${e.name === chosenName ? 'chosen' : ''}" data-i="${i}"><b>${esc(e.name)}</b>${esc(e.text)}</div>`).join('');
  el.querySelectorAll('.example').forEach((d) => (d.onclick = () => {
    el.querySelectorAll('.example').forEach((x) => x.classList.remove('chosen'));
    d.classList.add('chosen');
    onChoose(+d.dataset.i);
  }));
}

function renderInstruction(sel, title, text) {
  $(sel).innerHTML = text ? `<b>${title}</b> <small class="muted">(personalized instruction)</small><br>${esc(text)}` : '';
}

// human select -> (writing_choice_1) -> [model_7 translate]~ -> (writing_style_1) -> [model_7 generate]~ -> (question_examples_1)*
async function chooseWriting(index) {
  for (const id of ['#writing_style', '#question_examples', '#question_style']) $(id).innerHTML = '';
  const { writing_style, question_examples } = await withLoading($('#writing_style'), 'Personalising your writing style and drafting question styles…', () => api('/api/style/writing-choice', { index }));
  renderInstruction('#writing_style', 'Your writing style', writing_style);
  renderExamples('#question_examples', question_examples, null, chooseQuestion);
}

// human select -> (question_choice_1) -> [model_7 translate]~ -> (question_style_1)
async function chooseQuestion(index) {
  $('#question_style').innerHTML = '';
  const { question_style } = await withLoading($('#question_style'), 'Personalising your question style…', () => api('/api/style/question-choice', { index }));
  renderInstruction('#question_style', 'Your question style', question_style);
  toast('Styles saved.');
}
