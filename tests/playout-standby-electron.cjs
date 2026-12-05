'use strict';

const { app, ipcMain, nativeImage } = require('electron');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const { promisify } = require('node:util');
const { setTimeout: sleep } = require('node:timers/promises');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { createServer } = require('../app/server.cjs');
const { openDeckOutput } = require('../app/deck-output.cjs');

const profile = mkdtempSync(path.join(os.tmpdir(), 'graphx-standby-'));
app.setPath('userData', profile);
app.on('window-all-closed', () => {});
async function wait(read, why) {
  const end = performance.now() + 7000;
  do { const value = await read(); if (value) return value; await sleep(10); } while (performance.now() < end);
  throw Error(why);
}
function center(image) {
  const {width,height} = image.getSize();
  const [b,g,r,a] = image.crop({x:Math.floor(width/2),y:Math.floor(height/2),width:1,height:1}).toBitmap();
  return {r,g,b,a};
}

async function verify() {
  const green = path.join(profile, 'vert-750.mp4');
  await promisify(execFile)(process.env.GRAPHX_FFMPEG || 'ffmpeg', [
    '-loglevel','error','-f','lavfi','-i','color=c=lime:s=64x36:r=25:d=18',
    '-f','lavfi','-i','sine=frequency=750:sample_rate=48000:duration=18',
    '-c:v','libx264','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',green
  ]);
  let reader;
  const server = createServer({dataDir:path.join(profile,'show'),onNextPreview:()=>reader?.nextPreview});
  const base = await server.listen();
  reader = await openDeckOutput(server,base);
  const contents = reader.window.webContents;
  const state = () => server.playout.snapshot();
  const send = (type,options={}) => server.playout.command({type,sessionId:state().sessionId,generation:state().generation,requestId:randomUUID(),...options});
  const regie = (type,options={}) => server.production.command({type,sessionId:server.production.snapshot().sessionId,requestId:randomUUID(),...options});
  const sample = [], paints = [];
  let observing = false;
  function paint(_e,_dirty,image) { if (observing) paints.push(center(image)); }
  function pcm(event,p) {
    if (!observing || event.sender!==contents) return;
    const pcm = Buffer.from(p.pcm.buffer,p.pcm.byteOffset,p.pcm.byteLength);
    let crossings=0, peak=0;
    for(let i=4;i<pcm.length;i+=4){
      const value=pcm.readInt16LE(i);
      if(pcm.readInt16LE(i-4)<0 && value>=0) crossings++;
      peak=Math.max(peak,Math.abs(value));
    }
    sample.push({generation:p.generation,crossings,peak});
  }
  async function add(file,name) {
    return server.playout.import(createReadStream(file),'video/mp4',name,(await fs.stat(file)).size);
  }
  ipcMain.on('graphx:embedded-pcm',pcm);contents.on('paint',paint);
  try {
    await wait(()=>state().audio.devices.some(d=>d.deviceId==='graphx:meter'),'Décodeur manquant.');
    const current=await add(green,'A • vert 750 Hz.mp4'), next=await add(path.join(__dirname,'fixtures/playout/noir-rouge-son.mp4'),'B • rouge 900 Hz.mp4');
    const invalidMaster=path.join(profile,'piste-absente.mp4');
    await fs.writeFile(invalidMaster,Buffer.from('000000146674797069736f6d0000000069736f6d','hex'));
    const invalid=await add(invalidMaster,'Index MP4 sans piste');
    await regie('configure',{profile:{mode:'C'}});
    server.playout.setEmbeddedAvailable(true);
    await send('audio.set',{deviceId:'graphx:embedded',muted:false,gain:1});
    await send('playout.cue',{assetId:current.id});
    await wait(()=>state().state==='Cued','CUE courant.');
    await send('playout.take');
    await wait(()=>state().state==='Playing' && state().positionMs>150,'GO courant.');
    const {generation,instanceId,positionMs:positionBefore} = state();
    // Delay the next master only. Observe the actual live DOM node, decoder paints and PCM concurrently.
    let requests=0;
    contents.session.webRequest.onBeforeRequest({urls:[base+'/api/v2/assets/'+next.id+'*']},(_request,callback)=>{
      requests++; setTimeout(()=>callback({}),450);
    });
    await contents.executeJavaScript("window.qaLiveVideo=document.querySelector('#decode video');true");
    observing=true;
    await send('playout.cueNext',{assetId:invalid.id,expectedNextId:null});
    await wait(()=>state().nextCue?.state==='Error','Source suivante invalide non signalée.');
    const failed=state().nextCue;
    assert.equal(state().state,'Playing');assert.equal(state().instanceId,instanceId);
    await send('playout.cueNext',{assetId:next.id,inMs:505,outMs:1000,clipGain:.4,hold:false,expectedNextId:failed.id});
    const ticket=state().nextCue.id;
    assert.equal(state().nextCue.state,'Preparing');
    await assert.rejects(send('playout.takeNext',{nextId:ticket}));
    await assert.rejects(send('playout.cancelNext',{nextId:'old-slot'}));
    await assert.rejects(send('playout.cueNext',{assetId:current.id,expectedNextId:null}));
    async function unchanged() {
      const current=state();
      assert.equal(current.generation,generation);assert.equal(current.instanceId,instanceId);assert.equal(current.state,'Playing');
      assert.ok(await contents.executeJavaScript("document.querySelector('#decode video')===qaLiveVideo && !qaLiveVideo.paused && !qaLiveVideo.muted"));
    }
    await unchanged();
    await wait(()=>state().nextCue?.state==='Cued','Première image suivante retenue.');
    await wait(()=>sample.length>=24,'PCM du clip courant interrompu.');
    await unchanged();
    const positionAfter=state().positionMs;
    assert.ok(positionAfter>positionBefore,'Le PTS courant doit avancer pendant le CUE suivant.');
    const held=state().nextCue;
    assert.ok(held.framePtsMs<=505 && held.framePtsMs>=479);
    assert.ok(await contents.executeJavaScript("window.qaNextVideo=Array.from(document.querySelectorAll('#decode video')).find(v=>v!==qaLiveVideo);qaNextVideo.paused && qaNextVideo.muted"));
    const previewResponse=await fetch(base+'/api/v2/playout/next-preview.png?nextId='+ticket);
    assert.equal(previewResponse.status,200);
    const preview=center(nativeImage.createFromBuffer(Buffer.from(await previewResponse.arrayBuffer())));
    assert.ok(preview.r>220 && preview.g<35 && preview.a===255);
    assert.equal((await fetch(base+'/api/v2/playout/next-preview.png?nextId=wrong')).status,409);
    const onAir=center(reader.image);
    assert.ok(onAir.g>220 && onAir.r<35 && onAir.a===255);
    assert.ok(paints.every(p=>p.g>220 && p.r<35 && p.a===255));
    assert.ok(sample.every(p=>p.generation===generation && p.crossings>=14 && p.crossings<=16 && p.peak>2000),'Le PCM du Programme courant a changé.');
    observing=false;
    await send('playout.stop');
    assert.equal(state().nextCue.id,ticket);
    await assert.rejects(send('playout.promoteNext',{nextId:ticket}),/tally/);
    await assert.rejects(send('playout.takeNext',{nextId:ticket}),/Split/);
    await regie('configure',{profile:{mode:'A'}});
    // Transfer the retained media element; no load() or seek or new media request to get this first frame.
    const countBefore=requests;
    await send('playout.takeNext',{nextId:ticket});
    await wait(()=>state().state==='Playing','GO suivant après retour au direct.');
    assert.equal(state().assetId,next.id);assert.notEqual(state().instanceId,instanceId);
    assert.equal(state().nextCue,null);assert.equal(state().framePtsMs,held.framePtsMs);
    assert.ok(await contents.executeJavaScript("document.querySelector('#decode video')===qaNextVideo && !qaNextVideo.paused"));
    await wait(()=>reader.image && center(reader.image).r>220,'Image rouge au GO suivant.');
    assert.equal(requests,countBefore);
    const extraMediaRequests=requests-countBefore;
    assert.equal(state().clipGain,.4);assert.equal(state().outMs,1000);assert.equal(state().hold,false);
    await send('playout.stop');
    await assert.rejects(send('playout.takeNext',{nextId:ticket}));
    await send('playout.cueNext',{assetId:next.id,expectedNextId:null});
    await wait(()=>state().nextCue?.state==='Cued','CUE privé hors antenne.');
    await send('playout.promoteNext',{nextId:state().nextCue.id});
    await wait(()=>state().state==='Cued','Chargement privé sur le lecteur.');
    await wait(()=>reader.image && center(reader.image).a===0,'La promotion hors antenne a publié une image.');
    assert.ok(await contents.executeJavaScript("document.querySelector('#decode video').paused && document.querySelector('#decode video').muted"));
    await send('playout.stop');
    await send('playout.cueNext',{assetId:next.id,expectedNextId:null});
    const emergencyTicket=state().nextCue.id;
    await regie('safety.panic');
    assert.equal(state().nextCue,null);
    await assert.rejects(send('playout.promoteNext',{nextId:emergencyTicket}));
    return {result:'PASS',date:new Date().toISOString(),runtime:process.versions.electron,platform:process.platform+' '+process.arch,
      sourceSHA256:{current:current.id,standby:next.id,invalid:invalid.id},
      duringStandby:{currentPTSBefore:positionBefore,currentPTSAfter:positionAfter,unchangedLiveElement:true,unchangedLiveInstance:true,unchangedLiveGeneration:true,
        programPixel:onAir,capturedPaints:paints.length,packets:sample.length,pcmStereoRate:48000,framesPerPacket:960,
        positiveZeroCrossingsPerPacket:[Math.min(...sample.map(p=>p.crossings)),Math.max(...sample.map(p=>p.crossings))],
        nextMediaElementPausedAndMuted:true,nextPTS:held.framePtsMs,nextPreviewPixel:preview},
      afterReturn:{adoptedSameMediaElement:true,extraMediaRequests,programPTS:held.framePtsMs,
        retainedTrim:{inMs:505,outMs:1000,hold:false,clipGain:.4},promotionWithoutGO:{programAlpha:0,paused:true,muted:true}},
      invalidNext:{state:failed.state,message:failed.error,liveContinued:true},
      guards:['GO pendant la préparation','Ticket remplacé ou périmé','Programme actif','Split sans tally',
        'GO direct en mode Split','Ticket consommé','Retrait d’urgence pendant la préparation'],
      physicalOutput:false};
  } finally {observing=false;contents.session.webRequest.onBeforeRequest(null);ipcMain.removeListener('graphx:embedded-pcm',pcm);contents.removeListener('paint',paint);reader.close();await server.close();}
}

app.whenReady().then(async()=>{
  let result=0;
  try {
    const report=await verify();
    if(process.env.GRAPHX_STANDBY_REPORT)await fs.writeFile(process.env.GRAPHX_STANDBY_REPORT,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
  } catch(e){console.error(e);result=1;}
  finally {await fs.rm(profile,{recursive:true,force:true,maxRetries:3});app.exit(result);}
});
