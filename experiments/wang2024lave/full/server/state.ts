import path from 'node:path';
import { DATA_DIR } from './store.js';
import { VectorStore } from './vectorStore.js';
import { TimelineStore } from './timeline.js';

/** video_vector_store_1 */
export const vectorStore = new VectorStore(path.join(DATA_DIR, 'vectors.json'));
/** timeline_n with its version history (for undo) */
export const timeline = new TimelineStore(path.join(DATA_DIR, 'timeline.json'));
