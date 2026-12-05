'use strict';

const { app, ipcMain, powerSaveBlocker } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { createReadStream, mkdtempSync } = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const { setTimeout: sleep } = require('node:timers/promises');
const appRoot = path.resolve(process.env.GRAPHX_SYNC_APPDIR || path.join(__dirname, '..'));
const { createServer } = require(path.join(appRoot, 'app/server.cjs'));
const { openDeckOutput } = require(path.join(appRoot, 'app/deck-output.cjs'));

const exec = promisify(execFile);
const ffmpeg = process.env.GRAPHX_FFMPEG || 'ffmpeg';
const seconds = Number(process.env.GRAPHX_SYNC_SECONDS || 1800);
const period = Number(process.env.GRAPHX_SYNC_PERIOD || 30);
const sourceHz = Number(process.env.GRAPHX_SYNC_HZ || 48000);
const reportPath = process.env.GRAPHX_SYNC_REPORT;
assert.ok(
  reportPath &&
    [44100, 48000].includes(sourceHz) &&
    Number.isInteger(seconds) &&
    seconds >= 8 &&
    seconds <= 7200 &&
    Number.isInteger(period) &&
    period >= 2 &&
    period <= seconds / 2,
  'Paramètres de recette invalides.',
);
const times = [];
for (let t = 1; t <= seconds - 1; t += period) times.push(t);
if (seconds - 1 - times.at(-1) >= 1) times.push(seconds - 1);

const round = (value) => Math.round(value * 1000) / 1000;
const median = (values) => quantile(values, 0.5);
function quantile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const f = (sorted.length - 1) * fraction,
    i = Math.floor(f),
    d = f - i;
  return sorted[i] * (1 - d) + sorted[Math.min(sorted.length - 1, i + 1)] * d;
}
function stats(values) {
  assert.ok(values.length, 'Échantillons manquants.');
  const min = values.reduce((best, value) => Math.min(best, value), Infinity);
  const max = values.reduce((best, value) => Math.max(best, value), -Infinity);
  return {
    min: round(min),
    mean: round(values.reduce((a, b) => a + b, 0) / values.length),
    median: round(median(values)),
    p95: round(quantile(values, 0.95)),
    max: round(max),
  };
}
function regress(xs, ys) {
  const mean = (v) => v.reduce((sum, n) => sum + n, 0) / v.length;
  const xm = mean(xs),
    ym = mean(ys),
    xx = xs.reduce((sum, x) => sum + (x - xm) ** 2, 0);
  const slope = xs.reduce((sum, x, i) => sum + (x - xm) * (ys[i] - ym), 0) / xx;
  const residual = ys.reduce((sum, y, i) => sum + (y - ym - slope * (xs[i] - xm)) ** 2, 0);
  return {
    msPerHour: round(slope * 3600),
    standardErrorMsPerHour: round(Math.sqrt(residual / (xs.length - 2) / xx) * 3600),
  };
}
async function wait(read, timeout, why) {
  const deadline = performance.now() + timeout;
  do {
    const value = read();
    if (value) return value;
    await sleep(20);
  } while (performance.now() < deadline);
  throw Error(why);
}
async function makeSource(filename) {
  // Both streams are generated on integer sample/frame indices, including the final marker.
  const gate = (rate, length) =>
    'gte(n,' +
    rate +
    ')*lt(mod(n-' +
    rate +
    ',' +
    period * rate +
    '),' +
    length +
    ')+' +
    'between(n,' +
    (seconds - 1) * rate +
    ',' +
    ((seconds - 1) * rate + length - 1) +
    ')';
  const flash = gate(50, 5),
    click = gate(sourceHz, Math.round(sourceHz * 0.04));
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=64x36:r=50:d=' + seconds,
    '-f',
    'lavfi',
    '-i',
    "aevalsrc='0.5*sin(2*PI*1000*t)*min(1," + click + ")':s=" + sourceHz + ':d=' + seconds,
    '-vf',
    "drawbox=x=20:y=10:w=24:h=16:color=black:t=fill,drawbox=x=20:y=10:w=24:h=16:color=white:t=fill:enable='" +
      flash +
      "'",
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-bf',
    '0',
    '-g',
    '50',
    '-crf',
    '20',
    '-c:a',
    'aac',
    '-b:a',
    '64k',
    '-movflags',
    '+faststart',
    filename,
  ];
  await exec(ffmpeg, args, { maxBuffer: 65536, timeout: 10 * 60 * 1000 });
}
async function reference(file) {
  // Independently decode the finished mux. Codec delay or pre-echo is measured rather than assumed away.
  const { stdout: gray } = await exec(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-threads',
      '2',
      '-i',
      file,
      '-an',
      '-vf',
      'crop=8:8:28:14,scale=1:1,format=gray',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 2 ** 21 },
  );
  const flash = [];
  for (let i = 0; i < gray.length; i++)
    if (gray[i] > 200 && (i === 0 || gray[i - 1] <= 200)) flash.push(i * 20);
  const proc = spawn(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-threads',
      '2',
      '-i',
      file,
      '-vn',
      '-ar',
      '48000',
      '-ac',
      '1',
      '-f',
      's16le',
      'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const done = new Promise((resolve, reject) => {
    proc.once('error', reject);
    proc.once('close', (code) => (code === 0 ? resolve() : reject(Error('Décodage audio ' + code))));
  });
  let frames = 0,
    lastPositive = -Infinity,
    leftover = null;
  const clicks = [];
  for await (let chunk of proc.stdout) {
    if (leftover !== null) {
      chunk = Buffer.concat([Buffer.from([leftover]), chunk]);
      leftover = null;
    }
    if (chunk.length % 2) {
      leftover = chunk.at(-1);
      chunk = chunk.subarray(0, -1);
    }
    for (let i = 0; i < chunk.length; i += 2, frames++) {
      if (Math.abs(chunk.readInt16LE(i)) < 1638) continue;
      if (frames - lastPositive > 24000) clicks.push(frames / 48);
      lastPositive = frames;
    }
  }
  await done;
  assert.equal(flash.length, times.length, 'Nombre de flashs du master');
  assert.equal(clicks.length, times.length, 'Nombre de clics du master');
  return times.map((t, i) => {
    assert.equal(flash[i], t * 1000);
    assert.ok(Math.abs(clicks[i] - flash[i]) < 2, 'Décalage source ' + (clicks[i] - flash[i]));
    return { t, flashMs: flash[i], clickMs: clicks[i], sourceDeltaMs: clicks[i] - flash[i] };
  });
}
async function run(profile) {
  const productionFiles={};
  for(const name of ['app/server.cjs','app/playout.cjs','app/deck-output.cjs','app/deck-preload.cjs','web/deck-output.mjs','web/deck-audio.mjs','web/clip-fades.mjs','web/deck-pcm-worklet.mjs']) {
    productionFiles[name]=createHash('sha256').update(await fs.readFile(path.join(appRoot,name))).digest('hex');
  }
  const input = path.join(profile, 'flash-click.mp4');
  console.log('Synthèse du master (' + seconds + ' s, ' + sourceHz + ' Hz).');
  await makeSource(input);
  const refs = await reference(input);
  const hash = createHash('sha256');
  for await (const data of createReadStream(input)) hash.update(data);
  const sourceHash = hash.digest('hex');
  const { stdout: ffversion } = await exec(ffmpeg, ['-version']);
  const server = createServer({ dataDir: path.join(profile, 'show') });
  const url = await server.listen(),
    reader = await openDeckOutput(server, url),
    contents = reader.window.webContents;
  const state = () => server.playout.snapshot();
  const send = (type, params = {}) =>
    server.playout.command({
      requestId: randomUUID(),
      sessionId: state().sessionId,
      generation: state().generation,
      type,
      ...params,
    });
  const packetMs = 20,
    renderQuantumMs = 128 / 48;
  let sample = null,
    lastPaint = 0,
    lastPacket = 0;
  function paint(_e, _dirty, image) {
    if (!sample) return;
    const at = performance.now(),
      prev = lastPaint;
    lastPaint = at;
    const color = image.crop({ x: 960, y: 540, width: 1, height: 1 }).toBitmap();
    const white = color[3] > 200 && color[0] > 200 && color[1] > 200 && color[2] > 200;
    if (white && !sample.wasWhite) {
      const row = { at, prev, copyMs: performance.now() - at, rttMs: null };
      sample.flashes.push(row);
      const posted = performance.now();
      void contents.executeJavaScript('0').then(
        () => {
          row.rttMs = performance.now() - posted;
        },
        () => {},
      );
    }
    sample.wasWhite = white;
    if (prev > sample.start) sample.paintGaps.push(at - prev);
  }
  function pcm(event, packet) {
    if (!sample || event.sender !== contents || packet.generation !== sample.generation) return;
    const at = performance.now(),
      prev = lastPacket;
    lastPacket = at;
    const bytes = Buffer.from(packet.pcm.buffer, packet.pcm.byteOffset, packet.pcm.byteLength);
    assert.equal(bytes.length, 3840);
    if (prev > sample.start) sample.packetGaps.push(at - prev);
    const last = sample.clicks.at(-1);
    if (last && last.after === null && sample.packetIndex === last.packetIndex + 1)
      last.after = at - last.at;
    for (let i = 0; i < 960; i++) {
      const level = Math.abs(bytes.readInt16LE(i * 4));
      if (level < 1638) continue;
      const frame = sample.packetIndex * 960 + i;
      if (frame - sample.lastPositive > 24000)
        sample.clicks.push({ at, i, packetIndex: sample.packetIndex, before: at - prev, after: null });
      sample.lastPositive = frame;
    }
    sample.packetIndex++;
  }
  contents.on('paint', paint);
  ipcMain.on('graphx:embedded-pcm', pcm);
  async function measure(asset, delayMs, endMs) {
    await send('playout.stop');
    await send('audio.set', { deviceId: 'graphx:embedded', muted: false, gain: 1, delayMs });
    await send('playout.cue', { assetId: asset.id, inMs: 0, outMs: endMs, hold: false });
    await wait(() => state().state === 'Cued', 20000, 'Première image indisponible : ' + state().error);
    const log = {
      start: performance.now(),
      generation: state().generation,
      wasWhite: false,
      lastPositive: -Infinity,
      packetIndex: 0,
      flashes: [],
      clicks: [],
      paintGaps: [],
      packetGaps: [],
    };
    sample = log;
    lastPaint = lastPacket = 0;
    const jitter = monitorEventLoopDelay({ resolution: 5 });
    jitter.enable();
    let progress;
    try {
      await send('playout.take');
      if (endMs > 60000)
        progress = setInterval(
          () =>
            console.log(
              'SYNC ' +
                Math.round(state().positionMs / 1000) +
                '/' +
                endMs / 1000 +
                ' s, ' +
                log.flashes.length +
                ' flashs / ' +
                log.clicks.length +
                ' clics.',
            ),
          60000,
        );
      await wait(
        () => {
          const s = state();
          if (s.state === 'Error') throw Error(s.error);
          return s.state === 'Ended';
        },
        endMs + 45000,
        'Fin du clip non reçue.',
      );
      await sleep(100);
    } finally {
      sample = null;
      jitter.disable();
      clearInterval(progress);
    }
    const expected = refs.filter((r) => r.flashMs + 150 < endMs);
    assert.equal(log.flashes.length, expected.length, 'Flashs observés ' + JSON.stringify(log.flashes));
    assert.equal(
      log.clicks.length,
      expected.length,
      'Clics observés ' + log.clicks.length + '/' + expected.length,
    );
    const paintStats = stats(log.paintGaps),
      packetStats = stats(log.packetGaps);
    const rows = expected.map((r, i) => {
      const v = log.flashes[i],
        a = log.clicks[i];
      assert.ok(Number.isFinite(v.rttMs) && v.rttMs > 0, 'Diagnostic de latence IPC manquant.');
      // The final sample arrives in a 960-frame packet. Estimate onset relative to its end.
      const audio = a.at - (960 - a.i) / 48;
      const delta = audio - v.at - r.sourceDeltaMs;
      assert.ok(
        Math.abs(v.at - log.start - r.flashMs) < 1000,
        'Le flash observé ne correspond pas au repère source.',
      );
      assert.ok(
        Math.abs(audio - log.start - r.clickMs) < 1000,
        'Le clic observé ne correspond pas au repère source.',
      );
      const frameGap = v.at - v.prev,
        packetJitter = Math.max(Math.abs(a.before - packetMs), Math.abs((a.after ?? packetMs) - packetMs));
      return {
        sourceSec: r.t,
        sourceDeltaMs: round(r.sourceDeltaMs),
        videoReceiptMs: round(v.at - log.start),
        packetReceiptMs: round(a.at - log.start),
        firstSampleInPacket: a.i,
        audioOnsetEstimateMs: round(audio - log.start),
        correctedAudioMinusVideoMs: round(delta),
        previousPaintGapMs: round(frameGap),
        adjacentPacketJitterMs: round(packetJitter),
        paintReadbackMs: round(v.copyMs),
        roundTripMs: round(v.rttMs),
        empiricalResolutionMs: round(
          frameGap + packetJitter + renderQuantumMs + v.rttMs + v.copyMs + 1000 / 48000,
        ),
      };
    });
    return {
      delayMs,
      durationSec: endMs / 1000,
      packetCount: log.packetIndex,
      paintCount: log.paintGaps.length + 1,
      rows,
      loopDelayP99Ms: round(jitter.percentile(99) / 1e6),
      loopDelayMaxMs: round(jitter.max / 1e6),
      paintGapMs: paintStats,
      packetGapMs: packetStats,
    };
  }
  try {
    await wait(
      () => state().audio.devices.some((d) => d.deviceId === 'graphx:meter'),
      10000,
      'Décodeur indisponible.',
    );
    server.playout.setEmbeddedAvailable(true); // Routes only to the IPC collector. No native output owner is attached.
    const size = (await fs.stat(input)).size;
    const imported = await server.playout.import(
      createReadStream(input),
      'video/mp4',
      'flash-clic-' + sourceHz + '.mp4',
      size,
    );
    assert.equal(imported.id, sourceHash);
    const calibration = [];
    for (const delayMs of [0, 100, 0, 100, 0, 100]) {
      const r = await measure(imported, delayMs, 1750);
      calibration.push({ delayMs, ...r.rows[0] });
    }
    const group = (value) =>
      calibration.filter((x) => x.delayMs === value).map((x) => x.correctedAudioMinusVideoMs);
    const added = median(group(100)) - median(group(0));
    const calibrationTolerance = Math.max(
      25,
      median(calibration.map((x) => x.empiricalResolutionMs)) * 1.5,
    );
    assert.ok(
      calibrationTolerance < 100 && Math.abs(added - 100) <= calibrationTolerance,
      'Retard injecté mal retrouvé : ' + added.toFixed(1) + ' ms',
    );
    console.log('Retard injecté 100 ms, mesuré ' + round(added) + ' ms. Début de la lecture intégrale.');
    const long = await measure(imported, 0, seconds * 1000);
    const rows = long.rows,
      deltas = rows.map((r) => r.correctedAudioMinusVideoMs);
    const fit = regress(
      rows.map((r) => r.sourceSec),
      deltas,
    );
    return {
      result: 'PASS',
      product:{version:require(path.join(appRoot,'package.json')).version,location:path.basename(path.dirname(appRoot))+'/'+path.basename(appRoot),productionFiles,fadeInMs:0,fadeOutMs:0},
      date: new Date().toISOString(),
      runtime: process.versions.electron,
      platform: process.platform + ' ' + process.arch,
      source: {
        sampleRate: sourceHz,
        outputRate: 48000,
        videoFps: 50,
        dimensions: [64, 36],
        durationSec: seconds,
        sha256: sourceHash,
        markerCount: refs.length,
        ffmpeg: ffversion.split('\n')[0],
        firstFlashSec: times[0],
        lastFlashSec: times.at(-1),
      },
      method:
        'Horloge monotone performance.now() du processus principal. Première peinture native blanche au centre du programme et premier échantillon PCM gauche dépassant 0,05 FS dans un paquet de 960 frames. Retrait du délai propre au master décodé indépendamment avec FFmpeg.',
      calibration: {
        injectedMs: 100,
        measuredMs: round(added),
        empiricalToleranceMs: round(calibrationTolerance),
        points: calibration,
      },
      softwareOffsetMs: stats(deltas),
      maxAbsMs: round(Math.max(...deltas.map(Math.abs))),
      drift: fit,
      empiricalResolutionMs: stats(rows.map((r) => r.empiricalResolutionMs)),
      measurement: long,
      limits: [
        'Mesure entre peinture Electron reçue et arrivée du PCM à la frontière IPC. Aucun signal physique transmis.',
        'Résolution empirique par repère : intervalle entre peintures, gigue adjacente de remise des paquets, quantum WebAudio (128/48000 s), aller-retour IPC contemporain, lecture pixel et pas PCM. Ne borne pas les latences fixes invisibles des appareils.',
        'Pente par moindres carrés du décalage sur le temps source. Son erreur standard décrit la dispersion logicielle. La capture externe sur la même horloge reste nécessaire pour qualifier la synchro en régie.',
      ],
    };
  } finally {
    sample = null;
    ipcMain.removeListener('graphx:embedded-pcm', pcm);
    contents.removeListener('paint', paint);
    reader.close();
    await server.close();
  }
}

(async () => {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'graphx-sync-'));
  app.setPath('userData', profile);
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.on('window-all-closed', () => {});
  await app.whenReady();
  const blocker = powerSaveBlocker.start('prevent-app-suspension');
  try {
    const report = await run(profile);
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
    console.log(
      'PASS ' +
        JSON.stringify({
          offset: report.softwareOffsetMs,
          drift: report.drift,
          markers: report.source.markerCount,
        }),
    );
    process.exitCode = 0;
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    powerSaveBlocker.stop(blocker);
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    app.exit(process.exitCode);
  }
})();
