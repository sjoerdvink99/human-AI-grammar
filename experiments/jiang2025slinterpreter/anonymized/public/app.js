// Application shell. The four processes of the design are four tabs of one application;
// they share the representations held by the server (r5, r8, r10, r11, r12), exactly as the
// design's connections describe.

import { clear, el, fmt, getJSON } from '/shared.js';
import { renderProcess1 } from '/p1.js';
import { renderProcess2 } from '/p2.js';
import { renderProcess3 } from '/p3.js';
import { renderProcess4 } from '/p4.js';

const app = {
  provider: null,
  round1: null, // r5_1, r9_1, r10_1, r11_1, r12_1
  latestScenario: null, // r5_2, r9_2, r10_2, r11_2, r12_2 (the newest round of process 3)
  features: null, // r8_1
  featureNames: null,
  log: [],

  registerScenario(round, log) {
    this.latestScenario = round;
    if (log) this.log = log;
    refreshChrome();
  },

  async reload(round1) {
    if (round1) this.round1 = round1;
    await loadAll();
    refreshChrome();
    renderActive();
  },
};

const sections = {
  1: document.getElementById('process-1'),
  2: document.getElementById('process-2'),
  3: document.getElementById('process-3'),
  4: document.getElementById('process-4'),
};
const renderers = {
  1: renderProcess1,
  2: renderProcess2,
  3: renderProcess3,
  4: renderProcess4,
};
let active = 1;

async function loadAll() {
  const status = await getJSON('/api/status');
  app.provider = status.provider;
  app.log = status.log ?? [];
  app.rounds = status.rounds ?? [];
  if (status.hasPipeline) {
    app.round1 = await getJSON('/api/round/1');
    app.features = (await getJSON('/api/features')).r8_1;
    app.featureNames = await getJSON('/api/schema');
    const scenarios = status.rounds.filter((round) => round.round > 1);
    app.latestScenario = scenarios.length
      ? await getJSON(`/api/round/${scenarios.at(-1).round}`)
      : null;
  } else {
    app.round1 = null;
    app.features = null;
    app.latestScenario = null;
  }
}

function refreshChrome() {
  const status = document.getElementById('status');
  clear(status);
  status.append(el('span', { class: 'pill', text: `model provider: ${app.provider ?? '…'}` }));
  if (app.round1) {
    status.append(
      el('span', {
        text: `r5_1: ${app.round1.graphSummary.nodes} nodes / ${app.round1.graphSummary.links} links · r10_1: ${app.round1.predictions.rows.length} pairs · r12_1 AUROC ${fmt(app.round1.evaluation.rows[0].auroc)}`,
      }),
    );
    if (app.latestScenario) {
      status.append(
        el('span', {
          text: ` · latest scenario: round ${app.latestScenario.round}, r12_2 AUROC ${fmt(app.latestScenario.evaluation.rows[0].auroc)}`,
        }),
      );
    }
  } else {
    status.append(el('span', { text: 'nothing computed yet — run process 1' }));
  }

  for (const button of document.querySelectorAll('#tabs button')) {
    const process = Number(button.dataset.process);
    button.disabled = process === 1 ? false : !app.round1;
    button.classList.toggle('active', process === active);
  }
}

function renderActive() {
  for (const [key, section] of Object.entries(sections)) {
    section.classList.toggle('hidden', Number(key) !== active);
  }
  renderers[active](sections[active], app);
}

document.getElementById('tabs').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  active = Number(button.dataset.process);
  refreshChrome();
  renderActive();
});

await loadAll();
refreshChrome();
renderActive();
