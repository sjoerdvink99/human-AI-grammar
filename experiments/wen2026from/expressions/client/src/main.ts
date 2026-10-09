import './style.css';
import { mountIntake } from './intake.ts';
import { mountPipeline } from './pipeline.ts';
import { mountTalk } from './talk.ts';
import { state } from './state.ts';
import { $, h } from './ui.ts';

const create = $('#create');
const intake = $('#intake');
const pipeline = $('#pipeline');
const sanctuaryView = $('#sanctuary');
const stage = $('#stage');
const overlay = $('#overlay');

let talkMounted = false;

function enterSanctuary() {
  const s = state.p1.vr_sanctuary!;
  create.hidden = true;
  sanctuaryView.hidden = false;
  s.enter(stage);
  if (!talkMounted) {
    // Process 2 continues from process 1 through vr_sanctuary.
    mountTalk(overlay, s);
    talkMounted = true;
  }
}

function leaveSanctuary() {
  state.p1.vr_sanctuary?.leave();
  sanctuaryView.hidden = true;
  create.hidden = false;
}

$('#back').addEventListener('click', leaveSanctuary);
const vol = $('#volume') as HTMLInputElement;
vol.addEventListener('input', () => state.p1.vr_sanctuary?.setVolume(Number(vol.value)));

pipeline.append(
  h('div', { class: 'placeholder' }, h('p', {}, 'Your answers shape a 360° place, a soundscape and a companion.'), h('p', { class: 'muted' }, 'They will appear here step by step.')),
);
mountIntake(intake, () => mountPipeline(pipeline, enterSanctuary));
