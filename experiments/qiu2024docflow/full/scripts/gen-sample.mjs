// One-off generator for the synthetic sample corpus (data/sample_corpus.csv).
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const env = { ...process.env }; delete env.CLAUDECODE;
const topics = [
  'COVID-19 transmission (aerosol, surfaces, household, children, masks) and COVID-19 vaccines (mRNA, efficacy, adverse events, boosters)',
  'COVID-19 treatments (antivirals, corticosteroids, monoclonal antibodies), long COVID symptoms, and risk factors (diabetes, obesity, age, smoking)',
  'cancer immunotherapy (checkpoint inhibitors, CAR-T), Alzheimer disease (amyloid, tau, diagnosis), and type 2 diabetes management (metformin, GLP-1)',
];
const rows = [];
for (const [i, t] of topics.entries()) {
  const prompt = `Write 25 distinct, realistic but fictional biomedical paper records about: ${t}. Vary study designs and findings. Return ONLY a JSON array of objects with fields: title (string), abstract (string, 3-5 sentences, concrete findings), journal (string), year (integer 2015-2024), study_type (one of: RCT, cohort, case-control, review, modeling, in vitro). No markdown.`;
  const r = spawnSync('claude', ['-p', prompt, '--output-format', 'json', '--model', 'sonnet'], { env, encoding: 'utf8', maxBuffer: 1e8 });
  const text = JSON.parse(r.stdout).result;
  const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
  arr.forEach((o) => rows.push(o));
  console.log('batch', i, arr.length);
}
const esc = (v) => '"' + String(v).replace(/"/g, '""') + '"';
const header = ['doc_id', 'title', 'abstract', 'journal', 'year', 'study_type'];
const lines = [header.join(',')].concat(rows.map((o, i) => [`D${String(i + 1).padStart(3, '0')}`, o.title, o.abstract, o.journal, o.year, o.study_type].map(esc).join(',')));
writeFileSync(new URL('../data/sample_corpus.csv', import.meta.url), lines.join('\n') + '\n');
console.log('wrote', rows.length);
