// Application state, named after the design identifiers (without versions).
// Persisted as one JSON file. Versioned identifiers keep their history where the
// design versions them (schema r4, assignments r11, charts r14, rationales r13).
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.SYSTEMX_DATA || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const FILE = path.join(DATA_DIR, 'state.json');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export function emptyState() {
  return {
    documents: [],          // r1  artifact multimodal *  {id,title,text,images:[{file,name}]}
    extracts: {},           // r2  artifact language *    docId -> {summary, concepts[]}
    overviewMap: null,      // r3  artifact visual        {points:[{docId,x,y,cluster}], clusters:[{id,label}]}
    schema: {               // r4  artifact graph         tree root → dimension → category
      version: 1,
      nodes: [{ id: 'root', label: 'Schema', kind: 'root', parentId: null, description: '' }],
    },
    schemaHistory: [],      // earlier r4 versions
    candidates: [],         // r5  artifact language *    {id,text,kind,parentId,rationale}
    criteria: null,         // r6  instruction record     {focus,targetId,kind,max}
    shortlist: [],          // r7  selection language *   {candidateId,text,kind,parentId,reason}
    codingRequest: null,    // r9  instruction record     {dimensionIds[],docIds[]}
    tasks: [],              // r10 artifact record *      {taskId,docId,dimensionId,categories[]}
    assignments: [],        // r11 selection record *     {taskId,docId,dimensionId,categoryId,evidence,evidenceVerified,modified}
    assignmentsVersion: 0,
    confidences: {},        // r12 evaluation numeric *   taskId -> 0..1
    rationales: {},         // r13 artifact language *    taskId -> sentence (r13_1 / r13_2)
    charts: [],             // r14 artifact visual *      {dimensionId,label,bars:[{categoryId,label,docIds}]}
    chartsVersion: 0,
    report: null,           // r15 + r13_3 + r16 + r17    {selection, docTexts, text, figureSvg, createdAt}
    reports: [],
  };
}

let state = load();

function load() {
  try { return { ...emptyState(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; }
  catch { return emptyState(); }
}

export function getState() { return state; }
export function save() { fs.writeFileSync(FILE, JSON.stringify(state, null, 2)); }
export function reset() { state = emptyState(); save(); }

/** Record a new schema version (r4_n → r4_n+1), keeping earlier ones. */
export function commitSchema(nodes) {
  state.schemaHistory.push(structuredClone(state.schema));
  if (state.schemaHistory.length > 30) state.schemaHistory.shift();
  state.schema = { version: state.schema.version + 1, nodes };
}
