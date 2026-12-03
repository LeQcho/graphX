const assert = require('node:assert/strict');
const test = require('node:test');

const sampleRate = 1000;
function audio(...channels) {
  return {
    sampleRate, length: channels[0].length, numberOfChannels: channels.length,
    getChannelData: index => channels[index]
  };
}

test('goal sound trimming removes quiet edges and keeps the whole span between channels', async () => {
  const { audibleRange } = await import('../web/match-audio.mjs');
  const left = new Float32Array(1000).fill(0.001), right = new Float32Array(1000);
  left.fill(-0.4, 240, 300);
  right.fill(0.7, 600, 700);
  assert.deepEqual(audibleRange(audio(left, right)), { offset: 0.23, duration: 0.5 });
});

test('sound trimming keeps audio at the file boundaries and recognizes silent files', async () => {
  const { audibleRange } = await import('../web/match-audio.mjs');
  const channel = new Float32Array(1000);
  assert.equal(audibleRange(audio(channel)), null);
  channel[0] = 0.006;
  channel[999] = -0.004;
  assert.deepEqual(audibleRange(audio(channel)), { offset: 0, duration: 1 });
});

test('manual IN and OUT points apply the same playback length without exceeding the file', async () => {
  const { trimPoints, playbackRange } = await import('../web/audio-trim.mjs');
  const duration = 2.5134;
  assert.deepEqual(trimPoints(null, duration), { inMs: 0, outMs: 2514 });
  assert.deepEqual(playbackRange(trimPoints(null, duration), duration), { offset: 0, duration });
  const selection = trimPoints({ inMs: 500, outMs: 1500 }, duration);
  assert.deepEqual(playbackRange(selection, duration), { offset: 0.5, duration: 1 });
  assert.deepEqual(trimPoints({ inMs: 5000, outMs: 0 }, duration), { inMs: 2513, outMs: 2514 });
});
