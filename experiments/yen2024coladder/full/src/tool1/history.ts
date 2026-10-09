// tool_1 extract (process 9): snapshots → changes* for one prompt block.
import type { Snapshot } from '../types.ts';

export interface BlockRevision {
  version: number;
  label: string;
  time: number;
  text: string;
  code: string;
}

/** changes — a pair of consecutive, differing revisions of one block. */
export interface BlockChange { before: BlockRevision; after: BlockRevision; promptChanged: boolean; codeChanged: boolean }

export function blockRevisions(snapshots: Snapshot[], blockId: string): BlockRevision[] {
  const revs: BlockRevision[] = [];
  for (const s of snapshots) {
    const b = s.tree.blocks[blockId];
    if (!b) continue;
    const rev = { version: s.version, label: s.label, time: s.time, text: b.text, code: s.code.segments[blockId] ?? '' };
    const last = revs[revs.length - 1];
    if (last && last.text === rev.text && last.code === rev.code) continue;
    revs.push(rev);
  }
  return revs;
}

export function extractBlockChanges(snapshots: Snapshot[], blockId: string): BlockChange[] {
  const revs = blockRevisions(snapshots, blockId);
  const changes: BlockChange[] = [];
  for (let i = 1; i < revs.length; i++) {
    changes.push({
      before: revs[i - 1],
      after: revs[i],
      promptChanged: revs[i - 1].text !== revs[i].text,
      codeChanged: revs[i - 1].code !== revs[i].code,
    });
  }
  return changes;
}
