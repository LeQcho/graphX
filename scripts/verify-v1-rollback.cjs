'use strict';

// Run with Node 22+ from a checkout containing the v0.4.2 tag.
// The drill uses only temporary profiles and prints its JSON evidence on success.
const assert = require('node:assert/strict');
const { execFileSync, fork } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(__dirname, '..');
const tag = 'v0.4.2';
const referenceCommit = '9c8473d6b7527c7eb32b6de5cde130ea4cfaa428';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const msSince = start => Math.round(performance.now() - start);

// Each opening is a fresh OS process. Only this test process receives its ephemeral URL.
async function serve(code, profile) {
  const { createServer } = require(path.join(code, 'app/server.cjs'));
  const server = createServer({ dataDir: profile, mode: 'web' });
  const url = await server.listen(0);
  process.once('disconnect', async () => {
    await server.close();
    if (server.status.saveError) throw Error(server.status.saveError);
  });
  process.send(url);
}

async function withStudio(code, profile, run) {
  const child = fork(__filename, ['--serve', code, profile], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const exit = once(child, 'exit');
  const timeout = setTimeout(() => child.kill('SIGKILL'), 30000);
  try {
    const [url] = await Promise.race([
      once(child, 'message'),
      exit.then(([status]) => { throw Error('Studio failed to start, exit ' + status); })
    ]);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    return await run(url);
  } finally {
    if (child.connected) child.disconnect();
    const [status, signal] = await exit.finally(() => clearTimeout(timeout));
    assert.equal(status, 0, 'Studio failed during the drill: ' + (signal || status));
  }
}

async function request(url, route, body, type = 'application/json', expected = 200) {
  const options = { signal: AbortSignal.timeout(8000) };
  if (body !== undefined) Object.assign(options, {
    method: 'POST', headers: { 'Content-Type': type }, body
  });
  const response = await fetch(url + route, options);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, expected, route + ': ' + (response.ok ? response.status : bytes.toString()));
  return bytes;
}

async function stateAt(url) {
  return JSON.parse(await request(url, '/api/state'));
}

async function offlineProject(url, version) {
  const diagnostics = JSON.parse(await request(url, '/api/diagnostics'));
  assert.equal(diagnostics.version, version);
  const state = await stateAt(url);
  assert.equal(state.status.mode, 'web');
  assert.equal(state.status.output.running, false);
  assert.equal(state.status.output.starting, false);
  assert.deepEqual(state.live, []);
  assert.equal(state.playback.enabled, false);
  assert.equal(state.playback.clockStartedAt, null);
  return state.project;
}

async function inventory(dir) {
  const hashes = {};
  async function visit(relative) {
    for (const entry of await fs.readdir(path.join(dir, relative), { withFileTypes: true })) {
      const file = path.join(relative, entry.name);
      if (entry.isDirectory()) await visit(file);
      else {
        assert.ok(entry.isFile(), file);
        hashes[file] = sha256(await fs.readFile(path.join(dir, file)));
      }
    }
  }
  await visit('');
  return hashes;
}

async function verifyMedia(url, project) {
  const names = [...new Set(project.cues.map(cue => cue.media).filter(Boolean))].sort();
  for (const name of names) {
    assert.equal(sha256(await request(url, '/media/' + name)), name.split('.')[0]);
  }
  return names;
}

async function playCue(url, project) {
  const target = project.cues.find(cue => cue.type === 'scene' && cue.sceneCueIds.length) ||
    project.cues.find(cue => !cue.skip && !['note', 'scene', 'liveInput'].includes(cue.type));
  assert.ok(target, 'Missing playable reference cue');
  await request(url, '/api/action', JSON.stringify({ type: 'go', id: target.id }));
  const live = (await stateAt(url)).live;
  const expected = target.type === 'scene' ? target.sceneCueIds : [target.id];
  assert.deepEqual(live.map(item => item.cue.id).sort(), [...expected].sort());
  return target.id;
}

async function playAndRemove(url, project) {
  const id = await playCue(url, project);
  await request(url, '/api/action', JSON.stringify({ type: 'out', id }));
  const deadline = performance.now() + 5000;
  while ((await stateAt(url)).live.length) {
    assert.ok(performance.now() < deadline, 'OUT did not complete');
    await delay(50);
  }
  return id;
}

async function exercise({ relative, originalCode, temporary, candidateVersion }) {
  const bytes = await fs.readFile(path.join(root, relative));
  const binary = bytes.subarray(0, 8).equals(Buffer.from('GRAPHX2\n'));
  const importRoute = binary ? '/api/archive' : '/api/import';
  const exportRoute = binary ? '/api/archive' : '/api/export';
  const type = binary ? 'application/octet-stream' : 'application/json';
  const area = await fs.mkdtemp(path.join(temporary, 'project-'));
  const witness = path.join(area, 'temoin');
  const candidate = path.join(area, 'candidate');

  // Capture the normalized reference using the tagged reader before judging the candidate.
  const baseline = await withStudio(originalCode, witness, async url => {
    await request(url, importRoute, bytes, type);
    const project = await offlineProject(url, '0.4.2');
    const media = await verifyMedia(url, project);
    const portable = await request(url, exportRoute);
    return { project, media, portable };
  });
  const originalHashes = await inventory(witness);
  const copyStart = performance.now();
  await fs.cp(witness, candidate, { recursive: true, errorOnExist: true, force: false });
  const copyMs = msSince(copyStart);
  assert.deepEqual(await inventory(candidate), originalHashes);

  const changed = { ...baseline.project, name: 'Répétition M1' };
  assert.notEqual(changed.name, baseline.project.name);
  const candidateExport = await withStudio(root, candidate, async url => {
    assert.deepEqual(await offlineProject(url, candidateVersion), baseline.project);
    assert.deepEqual(await verifyMedia(url, baseline.project), baseline.media);
    await request(url, '/api/action', JSON.stringify({ type: 'rename', name: changed.name }));
    assert.deepEqual((await stateAt(url)).project, changed);
    await playCue(url, changed);
    return request(url, exportRoute);
  });
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(candidate, 'project.json'))), changed);
  await withStudio(root, candidate, async url => {
    assert.deepEqual(await offlineProject(url, candidateVersion), changed);
  });

  // Forward transfer is also tested without the original profile or media cache.
  await withStudio(root, path.join(area, 'import-v1'), async url => {
    await request(url, importRoute, baseline.portable, type);
    assert.deepEqual(await offlineProject(url, candidateVersion), baseline.project);
    await verifyMedia(url, baseline.project);
  });

  // Real rollback: restore an untouched copy under the old code and exercise the transport.
  const restored = path.join(area, 'restaure');
  const rollbackStart = performance.now();
  await fs.cp(witness, restored, { recursive: true, errorOnExist: true, force: false });
  assert.deepEqual(await inventory(restored), originalHashes);
  const rollback = await withStudio(originalCode, restored, async url => {
    const project = await offlineProject(url, '0.4.2');
    assert.deepEqual(project, baseline.project);
    assert.deepEqual(await verifyMedia(url, project), baseline.media);
    const verifiedMs = msSince(rollbackStart);
    return { verifiedMs, cue: await playAndRemove(url, project) };
  });

  // Portability and rollback are separate promises. Here the candidate's edit must survive.
  await withStudio(originalCode, path.join(area, 'import-candidate'), async url => {
    await request(url, importRoute, candidateExport, type);
    assert.deepEqual(await offlineProject(url, '0.4.2'), changed);
    await verifyMedia(url, changed);
    if (binary) {
      const before = await stateAt(url);
      const broken = Buffer.from(candidateExport);
      broken[broken.length - 1] ^= 1;
      await request(url, importRoute, broken, type, 400);
      const after = await stateAt(url);
      assert.deepEqual(after.project, before.project);
      assert.equal(after.transportToken, before.transportToken);
      assert.deepEqual(after.live, []);
      await verifyMedia(url, before.project);
    }
  });

  // The old engine produced its own .bak on clean shutdown of the restored copy.
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(restored, 'project.json.bak'))), baseline.project);
  await fs.writeFile(path.join(restored, 'project.json'), '{');
  await withStudio(originalCode, restored, async url => {
    assert.deepEqual(await offlineProject(url, '0.4.2'), baseline.project);
    assert.equal((await stateAt(url)).status.recovered, true);
    await verifyMedia(url, baseline.project);
  });
  assert.deepEqual(await inventory(witness), originalHashes);
  assert.equal(sha256(await fs.readFile(path.join(root, relative))), sha256(bytes));
  return {
    fixture: relative, sha256: sha256(bytes), id: baseline.project.id, cues: baseline.project.cues.length,
    media: baseline.media, witnessFiles: Object.keys(originalHashes).length, copyMs,
    rollbackVerifiedMs: rollback.verifiedMs, playedThenRemoved: rollback.cue,
    referenceExportSha256: sha256(baseline.portable), candidateExportSha256: sha256(candidateExport),
    corruptArchiveCheck: binary ? 'rejected' : 'not applicable to JSON', recoveredFromBak: true
  };
}

async function main() {
  const commit = execFileSync('git', ['rev-parse', tag + '^{commit}'], { cwd: root, encoding: 'utf8' }).trim();
  assert.equal(commit, referenceCommit);
  const candidateVersion = require('../package.json').version;
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'graphx-rollback-'));
  try {
    const originalCode = path.join(temporary, 'code-v042');
    await fs.mkdir(originalCode);
    const tar = path.join(temporary, 'reference.tar');
    execFileSync('git', ['archive', '--output', tar, commit, 'app', 'web', 'package.json'], { cwd: root });
    execFileSync('tar', ['-xf', tar, '-C', originalCode]);
    const projects = [];
    for (const relative of [
      'tests/fixtures/v1/schema1.graphx', 'examples/Tournoi-baby-foot.graphx',
      'tests/fixtures/v1/media.graphx', 'tests/fixtures/v1/limite-250.graphx'
    ]) {
      projects.push(await exercise({ relative, originalCode, temporary, candidateVersion }));
    }
    console.log(JSON.stringify({
      result: 'PASS', date: new Date().toISOString(), reference: { tag, commit },
      candidateVersion, candidateStudioSha256: sha256(await fs.readFile(path.join(root, 'web/ui.js'))),
      node: process.version, os: process.platform, arch: process.arch, mode: 'web, loopback only',
      timing: 'rollbackVerifiedMs spans copying the saved profile, checking file hashes, starting tagged Node, verifying idle state and reading back referenced media.',
      checks: ['full normalized projects, cue order and stable references', 'SHA-256 of every referenced asset',
        'unchanged original profile tree and source fixtures', 'candidate edit survives reverse portable import',
        'candidate restarts offline after closing with a live cue',
        'tagged code restarts offline from original profile and an authentic .bak', 'software GO and OUT'],
      limits: ['No SDI, ATEM, audio, browser storage, Windows launcher or physical Companion surface exercised'],
      projects
    }, null, 2));
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

const run = process.argv[2] === '--serve' && process.send
  ? serve(process.argv[3], process.argv[4]) : main();
run.catch(error => { console.error(error); process.exitCode = 1; if (process.send) process.exit(1); });
