'use strict';

const { app, ipcMain, powerSaveBlocker }=require('electron');
const { execFile }=require('node:child_process');
const { promisify }=require('node:util');
const { createHash, randomUUID }=require('node:crypto');
const { mkdtempSync, createReadStream }=require('node:fs');
const fs=require('node:fs/promises');
const { setTimeout:sleep }=require('node:timers/promises');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');

const [media, appDir, reportPath]=process.argv.slice(2);
assert.ok(media && appDir && reportPath,'Utilisation : Electron test.cjs mire.mp4 Contents/Resources/app rapport.json');
const { createServer }=require(path.resolve(appDir,'app/server.cjs'));
const { openDeckOutput }=require(path.resolve(appDir,'app/deck-output.cjs'));
const expectedSHA='eb76f6d71eaec261ae3b7922130e7ada9bc7ab0c3f8753ad14e839dbdc2d54e9';
const inMs=4000,outMs=76000,rate=48000,threshold=.02,round=v=>Math.round(v*1000)/1000;
const profile=mkdtempSync(path.join(os.tmpdir(),'graphx-hd-salves-'));
app.setPath('userData',profile);
app.on('window-all-closed',()=>{});

function detector() {
  let index=0,previous=-Infinity;
  const groups=[];
  function ingest(bytes){
    assert.equal(bytes.length%4,0);
    for(let i=0;i<bytes.length;i+=4,index++){
      const level=Math.max(Math.abs(bytes.readInt16LE(i)),Math.abs(bytes.readInt16LE(i+2)))/32768;
      if(level<=threshold)continue;
      if(index-previous>rate/5)groups.push({first:index,last:index,peak:0});
      const g=groups.at(-1);g.last=index;g.peak=Math.max(g.peak,level);previous=index;
    }
  }
  return {ingest,get frames(){return index;},result:()=>groups.map(g=>({
    onsetMs:round(inMs+g.first/48),durationMs:round((g.last+1-g.first)/48),peak:round(g.peak)
  }))};
}
async function run(){
  const baseline=JSON.parse(await fs.readFile(path.join(__dirname,'../docs/v2/preuves/synchronisation-paquet-v2.json'),'utf8'));
  const productionFiles=baseline.measurements[0].product.productionFiles;
  for(const [name,sha] of Object.entries(productionFiles)){
    assert.equal(createHash('sha256').update(await fs.readFile(path.join(appDir,name))).digest('hex'),sha,name);
  }
  const ffmpeg=process.env.GRAPHX_FFMPEG||'ffmpeg';
  const {stdout:referencePCM}=await promisify(execFile)(ffmpeg,[
    '-hide_banner','-loglevel','error','-ss',String(inMs/1000),'-i',media,'-t',String((outMs-inMs)/1000),
    '-vn','-ar','48000','-ac','2','-f','s16le','pipe:1'
  ],{encoding:'buffer',maxBuffer:24*1024*1024});
  const reference=detector();reference.ingest(referencePCM);
  const refs=reference.result();assert.ok(refs.length>=8);assert.equal(reference.frames,(outMs-inMs)*48);
  const server=createServer({dataDir:path.join(profile,'show')});
  const base=await server.listen(),reader=await openDeckOutput(server,base), wc=reader.window.webContents;
  const state=()=>server.playout.snapshot();
  const send=(type,fields={})=>server.playout.command({type,sessionId:state().sessionId,generation:state().generation,requestId:randomUUID(),...fields});
  let generation,packetCount=0,publications=0,polls=0,start;
  const rendered=detector(),published=[],observed=[],pollTimes=[];
  function meter(event,msg){
    if(event.sender!==wc||msg.generation!==generation||msg.type!=='meters')return;
    publications++;
    if(msg.peak>threshold)published.push({pts:state().positionMs,peak:round(msg.peak)});
  }
  function pcm(event,msg){
    if(event.sender!==wc||msg.generation!==generation||msg.sessionId!==state().sessionId)return;
    const bytes=Buffer.from(msg.pcm.buffer,msg.pcm.byteOffset,msg.pcm.byteLength);
    assert.equal(bytes.length,3840);packetCount++;rendered.ingest(bytes);
  }
  ipcMain.on('graphx:deck-event',meter);ipcMain.on('graphx:embedded-pcm',pcm);
  async function until(fn,limit=9000){
    const end=performance.now()+limit;
    while(!fn()){if(performance.now()>end)throw Error('État lecteur : '+state().state+' '+state().error);await sleep(10);}
  }
  try{
    await until(()=>state().audio.devices.some(x=>x.deviceId==='graphx:meter'));
    const bytes=(await fs.stat(media)).size;
    const asset=await server.playout.import(createReadStream(media),'video/mp4',path.basename(media),bytes);
    assert.equal(asset.id,expectedSHA);
    server.playout.setEmbeddedAvailable(true); // The only owner is the IPC collector, upstream of any driver.
    await send('audio.set',{deviceId:'graphx:embedded',muted:false,gain:1,delayMs:0,channelPair:1});
    await send('playout.cue',{assetId:asset.id,inMs,outMs,hold:true,fadeInMs:0,fadeOutMs:0});
    await until(()=>state().state==='Cued');generation=state().generation;
    assert.equal(state().framePtsMs,inMs);
    await send('playout.take');await until(()=>state().state==='Playing');start=performance.now();
    const publicURL=base+'/api/v2/state';
    while(true){
      const res=await fetch(publicURL,{signal:AbortSignal.timeout(7000)});assert.ok(res.ok);
      const s=await res.json();assert.equal(s.generation,generation);
      polls++;pollTimes.push(performance.now()-start);
      if(s.audio.peak>threshold)observed.push({pts:s.positionMs,peak:round(s.audio.peak)});
      if(s.state==='Ended')break;
      assert.equal(s.state,'Playing');assert.ok(performance.now()-start<80000);
      await sleep(175);
    }
    const decoded=rendered.result();
    assert.equal(refs.length,decoded.length);
    function hits(h,expected){return h.filter(row=>Math.abs(row.pts-expected.onsetMs)<500);}
    for(const row of [...published,...observed])assert.equal(refs.filter(r=>Math.abs(r.onsetMs-row.pts)<500).length,1);
    const rows=refs.map((r,i)=>{
      const got=decoded[i];assert.ok(Math.abs(got.onsetMs-r.onsetMs)<300);
      assert.ok(Math.abs(got.durationMs-r.durationMs)<30);
      const pub=hits(published,r),poll=hits(observed,r);
      return {source:r,pcm:got,published:pub,polled:poll};
    });
    let worstPoll=0;for(let i=1;i<pollTimes.length;i++)worstPoll=Math.max(worstPoll,pollTimes[i]-pollTimes[i-1]);
    return {result:'PASS',date:new Date().toISOString(),commit:baseline.productCommit,runtime:process.versions.electron,
      source:{file:path.basename(media),sha256:asset.id,bytes,codec:'AVC 1920 × 1080p25, AAC stéréo 48 kHz',inMs,outMs,firstFramePtsMs:inMs},
      conditions:{sampleRate:rate,channelPair:1,gain:1,delayMs:0,fadeInMs:0,fadeOutMs:0,threshold,packetFrames:960,
        route:'PCM embarqué arrêté dans le collecteur IPC. Aucun pilote de sortie ouvert.',resourceSHA256:productionFiles},
      counts:{sourceBursts:refs.length,pcmBursts:decoded.length,publishedBursts:rows.filter(r=>r.published.length).length,polledBursts:rows.filter(r=>r.polled.length).length,
        sourceFrames:reference.frames,pcmFrames:rendered.frames,packetCount,publications,polls,meanPollIntervalMs:round((pollTimes.at(-1)-pollTimes[0])/(pollTimes.length-1)),maxPollIntervalMs:round(worstPoll)},
      methods:['Référence autonome FFmpeg décodée sur la fenêtre IN/OUT du master vérifié par SHA-256.',
        'Salves au-dessus de 0,02 pleine échelle sur au moins un canal, séparées par plus de 200 ms. PTS du PCM estimés sur le rang des échantillons depuis le début de la collecte.',
        'Chaque mise à jour privée du vumètre publiée par le décodeur est relevée avec le PTS du transport. La même API publique que l’endurance est lue en boucle avec une attente de 175 ms après la réponse.',
        'Les détections du vumètre sont associées au repère source le plus proche dans une fenêtre de ±500 ms. L’essai couvre les 72 secondes mesurées et la frontière logicielle.'],
      scope:'La longue épreuve utilisait le bus de mesure. Ici le même vumètre du mix Programme est interrogé sur la route embarquée virtuelle, ce qui donne aussi accès aux paquets PCM. La collecte démarre et se termine aux frontières des paquets et son origine diffère de celle du décodeur de référence.',
      conclusion:'Les '+refs.length+' salves du master ont été retrouvées dans le PCM de ces 72 secondes. Le vumètre en a publié '+rows.filter(r=>r.published.length).length+' et le client HTTP en a observé '+rows.filter(r=>r.polled.length).length+'. Le PCM des deux heures initiales reste non enregistré. Les 63,964 s concernent les détections du vumètre public sur cette autre exécution.',
      bursts:rows};
  }finally{ipcMain.removeListener('graphx:deck-event',meter);ipcMain.removeListener('graphx:embedded-pcm',pcm);reader.close();await server.close();}
}

app.whenReady().then(async()=>{
  const blocker=powerSaveBlocker.start('prevent-app-suspension');
  let status=0;
  try {const report=await run();await fs.writeFile(reportPath,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report.counts));}
  catch(e){console.error(e);status=1;}
  finally{powerSaveBlocker.stop(blocker);await fs.rm(profile,{recursive:true,force:true,maxRetries:3});app.exit(status);}
});
