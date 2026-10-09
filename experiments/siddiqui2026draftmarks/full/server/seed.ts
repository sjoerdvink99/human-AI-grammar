import { saveDoc } from './store.js';
import { buildDemoDoc } from './demoDoc.js';

const doc = buildDemoDoc();
saveDoc(doc);
console.log(`Seeded demo document ${doc.id}: open #/read/${doc.id}`);
