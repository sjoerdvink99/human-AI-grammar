// End-to-end smoke test of every model endpoint against a running server (npm run server).
// Usage: npx tsx scripts/smoke.ts
import { toParagraphs } from "../src/shared/compose";
import { DEFAULT_ANNOTATION_INSTRUCTIONS } from "../src/shared/defaults";
import { evaluateParagraphs } from "../src/shared/evaluate";
import { entityLabels, extractAll, maxEntityNumber } from "../src/shared/extract";
import { translateFacts } from "../src/shared/formal";

const BASE = process.env.BASE ?? "http://localhost:8787";
const q = process.argv[2] ?? "How do vaccines train the immune system?";

async function post(url: string, body: unknown): Promise<any> {
  const t = Date.now();
  const r = await fetch(BASE + url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  console.log(`${url}: ${r.status} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (!r.ok) throw new Error(j.error);
  return j;
}
const show = (label: string, v: unknown) => console.log(`  ${label}:`, JSON.stringify(v).slice(0, 400));

const gen = await post("/api/generate", { question: q, instructions: DEFAULT_ANNOTATION_INSTRUCTIONS });
const paras: string[] = gen.paragraphs;
const ex = extractAll(toParagraphs(paras));
show("paragraphs", paras.length);
show("evaluation", evaluateParagraphs(ex).map((e) => ({ valid: e.valid, warnings: e.warnings.length })));
const known = [...entityLabels(ex)].map(([id, l]) => `$${id} = ${l}`);
const next = maxEntityNumber(ex) + 1;
const firstEntity = ex[0].entities[0];

const [rep, so, fo, fu, exp, more] = await Promise.all([
  post("/api/repair", { items: [{ index: 0, annotated: "The [sun ($N1)] [heats ($R1, $N1, $N9)] the earth.", errors: ['Relation $R1 ("heats") refers to $N9, which is never marked as an entity.'] }], knownEntities: [] }),
  post("/api/second-opinion", { question: q, paragraphs: [paras[1]] }),
  post("/api/formalize", { plains: [ex[1].plain] }),
  post("/api/followup", { question: q, paragraphs: paras, selection: `the entity "${firstEntity.label}" ($${firstEntity.id})`, kind: "example", nextEntity: next, knownEntities: known }),
  post("/api/expand", { question: q, paragraph: paras[0], nextEntity: next }),
  post("/api/more", { question: q, paragraphs: paras, kind: "counterpoints", nextEntity: next, knownEntities: known }),
]);
show("repair", rep.results[0].annotated ?? rep.results[0].error);
show("second opinion", so.results[0].annotated ?? so.results[0].error);
show("formal", fo.results[0].code ?? fo.results[0].error);
if (fo.results[0].code) show("formal -> text", translateFacts(fo.results[0].code).text);
show("follow-up", fu.paragraph);
show("expand", exp.paragraphs);
show("more", more.paragraphs);
