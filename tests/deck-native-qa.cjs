'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { nativeImage } = require('electron');

async function eventually(read, message, timeout = 10000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  throw Error(message);
}

async function runDeckQA({ server, deckOutput, url }) {
  const checks = [], samples = {};
  const out = process.env.GRAPHX_QA_DIR;
  assert.ok(out, 'GRAPHX_QA_DIR requis pour la recette playout');
  const get = async route => (await fetch(url + route)).json();
  const state = () => get('/api/v2/state');
  async function send(type, params = {}, status = 200) {
    const { sessionId, generation } = await state();
    const res = await fetch(url + '/api/v2/commands', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, sessionId, generation, requestId: randomUUID(), ...params }) });
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data.playout || data;
  }
  async function until(wanted) {
    return eventually(async () => {
      const current = await state();
      if (current.state === 'Error' && wanted !== 'Error') throw Error(current.error);
      return current.state === wanted && current;
    }, 'Etat vidéo attendu : ' + wanted);
  }
  async function upload(name, mime, data) {
    const res = await fetch(url + '/api/v2/assets?name=' + name, { method: 'POST', headers: { 'Content-Type': mime }, body: data });
    const result = await res.json();
    assert.equal(res.status, 201, JSON.stringify(result)); return result.asset;
  }
  async function readImage(endpoint) {
    const res = await fetch(url + '/api/v2/playout/' + endpoint);
    if (!res.ok) return null;
    return nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
  }
  function pixel(img, x, y) {
    const at = (y * img.getSize().width + x) * 4;
    return [...img.toBitmap().subarray(at, at + 4)]; // CoreGraphics BGRA
  }
  const muted = () => deckOutput.window.webContents.executeJavaScript('document.querySelector("video")?.muted');
  const actual = async predicate => eventually(async () => {
    const img = await readImage('frame.png');
    if (!img || !img.getSize().width) return false;
    const c = pixel(img, 480, 270); return predicate(c) && c;
  }, 'Pixels programme attendus');
  const v1state = () => get('/api/state');
  const v1 = await v1state();
  const res = await fetch(url + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'go', id: v1.project.cues[0].id, transportToken: v1.transportToken }) });
  assert.equal(res.status, 200);
  const graphics = (await v1state()).live;

  const media = await fs.readFile(path.join(__dirname, 'fixtures/playout/noir-rouge-son.mp4'));
  const mp4 = await upload('noir-rouge-son.mp4', 'video/mp4', media);
  assert.equal(mp4.id, createHash('sha256').update(media).digest('hex'));
  await until('Idle');
  const requests = deckOutput.window.webContents.session.webRequest;
  const filter = { urls: [url + mp4.url + '*'] };
  const pending = [];
  requests.onBeforeRequest(filter, (_details, resolve) => { pending.push(resolve); });
  try {
    await send('playout.cue', { assetId: mp4.id });
    await eventually(() => pending.length, 'Le décodeur doit réclamer le vrai média.');
    assert.equal((await state()).state, 'Preparing');
    assert.equal((await state()).firstFrameReady, false);
    await send('playout.take', {}, 409);
    assert.deepEqual(await actual(c => c[3] === 0), [0,0,0,0]);
    assert.equal(await muted(), true);
  } finally {
    requests.onBeforeRequest(filter, null);
    pending.forEach(resume => resume({}));
  }
  checks.push('GO refusé pendant un CUE réellement retenu en entrée HTTP, programme transparent et élément audio muet.');
  const first = await until('Cued');
  assert.equal(first.framePtsMs, 0);
  assert.equal(first.durationMs, 1200);
  const firstPreview = await readImage('preview.png?generation=' + first.generation);
  samples.black = pixel(firstPreview, 30, 18);
  assert.deepEqual(samples.black, [0,0,0,255]);
  await actual(c => c[3] === 0);
  checks.push('MP4 AVC + AAC. Première image noire de PTS 0 conservée en préparation et transparente sur la sortie.');
  await send('playout.take');
  await until('Playing');
  assert.equal(await muted(), true);
  await actual(c => c[0] === 0 && c[1] === 0 && c[2] === 0 && c[3] === 255);
  await actual(c => c[2] > 200 && c[3] === 255);
  await send('playout.pause');
  const pause = await until('Paused');
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal((await state()).positionMs, pause.positionMs);
  assert.equal(await muted(), true);
  checks.push('GO libère le noir opaque puis le rouge. Pause maintient les pixels et la position. Son coupé faute de route.');
  await send('playout.seek', { positionMs: 505 });
  const sought = await until('Cued');
  assert.equal(sought.positionMs, 505); assert.equal(sought.framePtsMs, 480);
  await actual(c => c[2] > 200 && c[3] === 255); // The prior paused program is held during the new CUE.
  samples.red = pixel(await readImage('preview.png?generation=' + sought.generation), 30, 18);
  assert.ok(samples.red[2] > 200 && samples.red[3] === 255);
  const stale = await fetch(url + '/api/v2/playout/preview.png?generation=' + first.generation);
  assert.equal(stale.status, 409);
  await send('playout.take');
  await until('Ended');
  await actual(c => c[2] > 200 && c[3] === 255);
  assert.equal(await muted(), true);
  await send('playout.stop');
  await actual(c => c[3] === 0);
  checks.push('Seek à 505 ms acquitté sur la trame rouge de PTS 480 ms. Fin en hold, silence et retrait transparent.');
  await send('playout.cue', { assetId: mp4.id, inMs: 505, outMs: 810, hold: false });
  await until('Cued'); await send('playout.take');
  const end = await until('Ended'); assert.equal(end.positionMs, 810);
  await actual(c => c[3] === 0);
  checks.push('Lecture bornée à IN 505 et OUT 810 ms. La politique de retrait rend le programme transparent.');
  await send('playout.cue',{assetId:mp4.id,inMs:505,outMs:890,hold:false,loop:true});
  await until('Cued');await send('playout.take');await until('Playing');
  server.playout.protectEnd(true);
  try{
    await until('Ended');await actual(c=>c[2]>200 && c[3]===255);
    await new Promise(resolve=>setTimeout(resolve,200));
    assert.equal((await state()).state,'Ended');await actual(c=>c[2]>200 && c[3]===255);
  }finally{server.playout.protectEnd(false);}
  await send('playout.stop');await actual(c=>c[3]===0);
  checks.push('Tally Programme injecté hors matériel pendant le clip. Le décodeur garde la trame rouge à OUT malgré retrait et boucle. STOP après restitution rend la sortie transparente.');
  await eventually(async () => (await state()).audio.devices.some(d => d.deviceId === 'graphx:meter'), 'Bus de mesure 48 kHz');
  await send('audio.set', { deviceId: 'graphx:meter', muted: false, gain: .5 });
  await send('playout.cue', { assetId: mp4.id });
  const silent = await until('Cued');
  assert.equal(silent.audio.peak, 0); assert.equal(await muted(), true);
  await send('playout.take');
  const signal = await eventually(async () => {
    const s = await state();
    return s.state === 'Playing' && s.audio.peak > .01 && s.audio.rms > .005 && s.audio;
  }, 'Décodage audio 48 kHz vers la route silencieuse');
  assert.ok(signal.peak < .12);
  await send('audio.set', { muted: true }); assert.equal((await state()).audio.peak, 0);
  await eventually(muted, 'Élément sonore coupé.');
  await send('playout.stop');
  samples.audio = { route: 'graphx:meter', gain: .5, peak: signal.peak, rms: signal.rms };
  checks.push('Vrai PCM du clip vers bus de mesure 48 kHz sans sortie matérielle. CUE muet, crête et RMS après gain, mute et STOP.');
  const archive = await fs.readFile(path.join(__dirname, 'fixtures/v1/media.graphx'));
  const size = archive.readUInt32BE(8);
  const header = JSON.parse(archive.subarray(12, 12 + size));
  let offset = 12 + size, video;
  for (const entry of header.media) {
    if (entry.name.endsWith('.webm')) video = archive.subarray(offset, offset + entry.bytes);
    offset += entry.bytes;
  }
  const webm = await upload('Mire-alpha.webm', 'video/webm', video);
  await send('playout.cue', { assetId: webm.id });
  const alpha = await until('Cued');
  const thumbnail = await readImage('preview.png?generation=' + alpha.generation);
  assert.deepEqual(thumbnail.getSize(), { width: 32, height: 16 });
  samples.alpha = [4,16,28].map(x => pixel(thumbnail, x, 8)[3]);
  assert.deepEqual(samples.alpha, [0,128,255]); await actual(c => c[3] === 0);
  checks.push('Premier WebM VP9 à froid. Alpha 0/128/255 lu dans la vraie image conservée avant GO.');
  assert.deepEqual((await v1state()).live, graphics);
  checks.push('Les instances graphiques restent identiques pendant CUE, GO, PAUSE, SEEK, OUT et STOP du lecteur.');
  // A decoder crash must invalidate every previous CUE and silence the software routes.
  deckOutput.window.webContents.forcefullyCrashRenderer();
  const lost = await until('Error'); assert.equal(lost.firstFrameReady, false); assert.equal(lost.decoderConnected, false);
  await send('playout.take', {}, 409);
  assert.equal((await fetch(url + '/api/v2/playout/preview.png')).status, 503);
  checks.push('Perte du processus de décodage. CUE invalidé, GO refusé et miniature révoquée.');
  await eventually(async () => (await state()).decoderConnected, 'Reconnexion du décodeur à vide.');
  assert.equal((await state()).state, 'Error');
  await send('playout.take', {}, 409);
  await send('playout.cue', {assetId:mp4.id});
  const rearmed = await until('Cued');
  assert.ok(rearmed.generation > alpha.generation);
  await actual(c => c[3] === 0);
  await send('playout.stop');
  checks.push('Décodeur relancé hors antenne. Une nouvelle génération et un nouveau CUE sont exigés.');
  samples.cadences = {};
  for (const [name, point, expected] of [['2997',555,16*1001/30],['5994',555,33*1001/60],['50',555,540],['vfr',620,520]]) {
    const filename = 'cadence-'+name+'.mp4';
    const item = await upload(filename,'video/mp4',await fs.readFile(path.join(__dirname,'fixtures/playout',filename)));
    await send('playout.cue',{assetId:item.id,inMs:point});
    const ready = await until('Cued');
    assert.ok(Math.abs(ready.framePtsMs - expected) < .1, JSON.stringify(ready));
    samples.cadences[name] = {inMs:point,ptsMs:ready.framePtsMs};
    await send('playout.take'); await until('Playing'); await send('playout.stop');
  }
  checks.push('CUE et GO au vrai PTS pour 50, 30000/1001, 60000/1001 i/s et source VFR dont une trame couvre 520–760 ms.');
  for (const [filename,mime] of [['noir-rouge-hevc.mp4','video/mp4'],['noir-rouge-prores422.mov','video/quicktime']]) {
    const source = await fs.readFile(path.join(__dirname,'fixtures/playout',filename));
    const clip = await upload(filename,mime,source);
    assert.equal(clip.id,createHash('sha256').update(source).digest('hex'));
    assert.equal(createHash('sha256').update(Buffer.from(await (await fetch(url+clip.url)).arrayBuffer())).digest('hex'),clip.id);
    await send('playout.cue',{assetId:clip.id,inMs:505,outMs:890,hold:true});
    const ready = await until('Cued'); assert.equal(ready.framePtsMs,480);
    await send('playout.take'); await until('Playing');
    await actual(c=>c[2]>190 && c[3]===255); await until('Ended');
    await send('playout.restart'); const held = await until('Cued');
    assert.equal(held.framePtsMs,480); await actual(c=>c[2]>190 && c[3]===255);
    await send('playout.stop'); await actual(c=>c[3]===0);
  }
  checks.push('HEVC MP4 natif et ProRes 422 MOV + PCM par dérivé AVC/AAC macOS : source originale conservée, IN 505, GO rouge, OUT 890, hold, restart à 505 et STOP.');
  const mov = await upload('stinger-4444.mov', 'video/quicktime', await fs.readFile(path.join(__dirname,'fixtures/playout/stinger-4444.mov')));
  const sequenceURL = url + '/api/v2/stingers/' + mov.id + '/';
  assert.equal((await fetch(sequenceURL+'manifest.json')).status, 404);
  const production = await get('/api/v2/production');
  const configured = await fetch(url + '/api/v2/production', {method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({type:'configure',sessionId:production.sessionId,requestId:randomUUID(),
      profile:{mode:'B',entryAsset:mov.id,exitAsset:mov.id,entryCutMs:400,exitCutMs:400}})});
  assert.equal(configured.status,200,await configured.text());
  const manifest = await (await fetch(sequenceURL+'manifest.json')).json();
  assert.deepEqual(manifest.frames,Array.from({length:25},(_,i)=>i*40));
  assert.deepEqual(manifest.coverage,[{inMs:320,outMs:720}]);
  async function cached(i) {
    return nativeImage.createFromBuffer(Buffer.from(await (await fetch(sequenceURL + i + '.png')).arrayBuffer()));
  }
  const front = await cached(2), cut = await cached(10), clear = await cached(24);
  samples.prores = { pts:manifest.frames[10], alpha:[pixel(front,10,40)[3],pixel(front,43,40)[3],pixel(front,110,40)[3]],
    cutAlpha:pixel(cut,159,89)[3], endAlpha:pixel(clear,80,40)[3] };
  assert.deepEqual(samples.prores, {pts:400,alpha:[255,128,0],cutAlpha:255,endAlpha:0});
  checks.push('Stinger MOV ProRes 4444 préparé sur réglage de la régie. 25 trames aux PTS attendus, alpha 255/128/0, couverture à 400 ms et fin transparente.');
  const bad = await fetch(url+'/api/v2/production',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({type:'configure',sessionId:production.sessionId,requestId:randomUUID(),
      profile:{mode:'B',entryAsset:mov.id,exitAsset:mov.id,entryCutMs:80,exitCutMs:400}})});
  assert.equal(bad.status,409);
  assert.match((await bad.json()).error,/opaque/);
  const control = new (require('electron').BrowserWindow)({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,sandbox:true}});
  try {
    await control.loadURL(url+'/production.html');
    await eventually(()=>control.webContents.executeJavaScript("document.querySelector('#ruleTarget').options.length>0"),'Éditeur stingers connecté');
    await control.webContents.executeJavaScript(`(()=>{
      const set=(id,v)=>{const el=document.getElementById(id);el.value=v;el.dispatchEvent(new Event('change'));};
      set('ruleScope','clip');set('ruleTarget',${JSON.stringify(mp4.id)});set('ruleDirection','in');
      set('ruleSource','off');document.getElementById('stingerRule').requestSubmit();
    })()`);
    await eventually(async()=>{const r=await get('/api/v2/production');return r.stingerRules?.clips?.[mp4.id]?.in?.assetId==='';},'Coupe franche explicite sauvegardée au niveau clip');
    const capture=Buffer.from(await (await fetch(url+'/api/v2/archive')).arrayBuffer());
    const magic=Buffer.from('GRAPHX-PLAYOUT-2\n');
    const indexSize=capture.readUInt32BE(magic.length);
    const index=JSON.parse(capture.subarray(magic.length+4,magic.length+4+indexSize));
    assert.equal(index.stingerRules.clips[mp4.id].in.assetId,'');
    assert.equal(index.stingerRules.project.out.assetId,mov.id);
  } finally {control.destroy();}
  checks.push('CUT ProRes hors de la plage opaque refusé avant activation. Coupe franche par clip enregistrée depuis la régie et archivée avec le retour par défaut.');

  await require('./stinger-sound-qa.cjs').testStingerSound({server,deckOutput,url,get,send,upload,until,eventually,clip:mp4,checks,samples});
  const report = { result: 'PASS', date: new Date().toISOString(), backend: 'Electron ' + process.versions.electron, checks, samples,
    limits: ['Aucune sortie physique activée. Les routes audio, niveaux, délais et dérive du banc sont à mesurer.'] };
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'playout.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('GRAPHX_PLAYOUT_QA ' + JSON.stringify(report));
}

module.exports = { runDeckQA };
