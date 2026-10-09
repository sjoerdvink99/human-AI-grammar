import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-'));
const R = await import('../server/rooms.js');

test('room lifecycle: join, select images, stories need a composite, new round', async () => {
  const room = R.createRoom('Fam');
  assert.equal(R.findRoomByCode(room.code).id, room.id);
  const a = await R.updateRoom(room.id, (r) => R.addMember(r, 'Ada'));
  const b = await R.updateRoom(room.id, (r) => R.addMember(r, 'Ben'));
  await R.updateRoom(room.id, (r) => { R.putImage(r, a, { file: 'a.jpg', mime: 'image/jpeg' }); R.putImage(r, b, { file: 'b.jpg', mime: 'image/jpeg' }); R.putImage(r, a, { file: 'a2.jpg', mime: 'image/jpeg' }); });
  let r = R.loadRoom(room.id);
  assert.equal(R.currentRound(r).images.length, 2, 'one image per member');
  assert.throws(() => R.addStory(r, a, 1, { file: 's.webm', mime: 'audio/webm' }), /finished composite/);
  assert.throws(() => R.startRound(r), /finish the current composite/);
  R.currentRound(r).composite_image.status = 'ready';
  R.addStory(r, a, 1, { file: 's.webm', mime: 'audio/webm', durationSec: 12.4 });
  R.startRound(r);
  assert.equal(r.rounds.length, 2);
  assert.equal(r.rounds[0].stories.length, 1, 'earlier rounds are kept');
});
