'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { importArchive, manifest: describeArchive } = require('../app/archive.cjs');
const { act, createState, validateProject } = require('../app/model.cjs');
const corpus = require('./fixtures/v1/manifest.json');

const root = path.join(__dirname, '..');
const fixture = file => path.join(__dirname, 'fixtures', 'v1', file);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Object member order is cosmetic. Cue, scene, slot and layer array order is meaningful.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

test('published V1 fixtures, media and Companion pages match their frozen bytes', async () => {
  for (const file of corpus.files) {
    const bytes = await fs.readFile(path.join(root, file.path));
    assert.equal(bytes.length, file.bytes, file.path);
    assert.equal(sha256(bytes), file.sha256, file.path);
  }
  assert.equal(corpus.files.filter(file => file.role === 'companion-profile').length, 4);
});

for (const reference of corpus.projects) {
  test('V1 normalized project and initial transport match the reference: ' + reference.name, async t => {
    const file = path.join(root, reference.path);
    let project;
    if (reference.format === 'archive') {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'graphx-v1-corpus-'));
      t.after(() => fs.rm(dir, { recursive: true, force: true }));
      const mediaDir = path.join(dir, 'media');
      await fs.mkdir(mediaDir);
      project = await importArchive(createReadStream(file), dir);

      const names = await fs.readdir(mediaDir);
      assert.deepEqual(names.sort(), reference.media.map(asset => asset.name).sort());
      for (const asset of reference.media) {
        const bytes = await fs.readFile(path.join(mediaDir, asset.name));
        assert.equal(bytes.length, asset.bytes, asset.name);
        assert.equal(sha256(bytes), path.parse(asset.name).name, asset.name);
        assert.equal(project.cues.filter(cue => cue.media === asset.name).length, 2, asset.name);
      }
    } else {
      const raw = JSON.parse(await fs.readFile(file, 'utf8'));
      assert.equal(raw.schema, reference.schema);
      project = validateProject(raw);
    }
    assert.equal(project.id, reference.id);
    assert.equal(project.cues.length, reference.cueCount);
    assert.equal(sha256(JSON.stringify(canonical(project))), reference.normalizedSha256,
      'Project contents differ from normalization by v0.4.2');
    const state = createState(project);
    assert.deepEqual(state.live, []);
    assert.equal(state.playback.enabled, false);
    assert.equal(state.playback.nextId, reference.firstCueId);
  });
}

test('the 250-cue reference refuses an extra cue without changing the rundown', async () => {
  const project = JSON.parse(await fs.readFile(fixture('limite-250.graphx'), 'utf8'));
  const state = createState(project);
  const before = structuredClone(state.project);
  assert.throws(() => act(state, { type: 'add', kind: 'title' }), /250/);
  assert.deepEqual(state.project, before);
});

test('V1 refuses nested and dangling scene targets while the valid title stays live', async () => {
  const state = createState(JSON.parse(await fs.readFile(fixture('rejets.graphx'), 'utf8')));
  act(state, { type: 'go', id: 'titre' }, 1000);
  const live = structuredClone(state.live);
  for (const id of ['scene-imbriquee', 'scene-orpheline']) {
    assert.throws(() => act(state, { type: 'go', id }, 2000), /Scène invalide/);
    assert.deepEqual(state.live, live);
  }
});

test('a project with a missing media file cannot export a portable archive', async t => {
  const project = validateProject(JSON.parse(await fs.readFile(fixture('rejets.graphx'), 'utf8')));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'graphx-v1-missing-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, 'media'));
  const missing = project.cues.find(cue => cue.id === 'media-absent');
  await assert.rejects(describeArchive(project, dir), error =>
    error.code === 'ENOENT' && path.basename(error.path) === missing.media);
});
