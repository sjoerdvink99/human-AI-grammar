import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvg } from '../server/models.ts';
import { renderSoundscape, SAMPLE_RATE } from '../server/synth.ts';
import { FACES, faceDirection, directionToEquirect } from '../client/src/tools/cubemapMath.ts';
import { respond } from '../client/src/tools/responder.ts';
import { CompanionChoiceSchema, SOUND_LAYER_TYPES } from '../shared/types.ts';

test('sanitizeSvg strips scripts, handlers, external refs and forces size', () => {
  const s = sanitizeSvg(
    'here: <svg width="10" viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" fill="url(#g)"/><image href="http://x/y.png"/><use href="#a"/></svg> done',
  );
  assert.ok(s.startsWith('<svg'));
  assert.ok(!/script|onclick|http:\/\/x/.test(s));
  assert.ok(s.includes('href="#a"'));
  assert.ok(s.includes('viewBox="0 0 2048 1024"'));
});

test('renderSoundscape renders every layer type to a valid WAV', () => {
  const wav = renderSoundscape(
    { layers: SOUND_LAYER_TYPES.map((type) => ({ type, gain: 0.3, brightness: 0.5, rate: 0.5, pitch_hz: 220, pan: 0 })) },
    5,
  );
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.length, 44 + 5 * SAMPLE_RATE * 4);
  let nonZero = 0;
  for (let i = 44; i < wav.length; i += 400) if (wav.readInt16LE(i) !== 0) nonZero++;
  assert.ok(nonZero > 100);
});

test('cube face centres map to the expected equirect positions', () => {
  const centre = (f: (typeof FACES)[number]) => directionToEquirect(...faceDirection(f, 0, 0));
  assert.deepEqual(centre('nz').map((x) => +x.toFixed(3)), [0.5, 0.5]); // straight ahead
  assert.equal(+centre('px')[0].toFixed(3), 0.75); // right
  assert.equal(+centre('py')[1].toFixed(3), 0); // zenith
  assert.equal(+centre('ny')[1].toFixed(3), 1); // nadir
});

test('companion_choice is restricted to the fixed set', () => {
  assert.ok(CompanionChoiceSchema.safeParse('cat').success);
  assert.ok(!CompanionChoiceSchema.safeParse('dragon').success);
});

test('tool_2 responder is deterministic and handles crisis language', () => {
  const info = { companion: 'cat' as const };
  assert.equal(respond('I feel anxious', info, 0), respond('I feel anxious', info, 0));
  assert.match(respond('I want to hurt myself', info, 3), /crisis line/);
  assert.match(respond('my day was long at work', info, 0), /your day was long/);
});
