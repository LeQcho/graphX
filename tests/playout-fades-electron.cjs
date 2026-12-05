'use strict';

const { app, ipcMain } = require('electron');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const { setTimeout:sleep } = require('node:timers/promises');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { createServer } = require('../app/server.cjs');
const { openDeckOutput } = require('../app/deck-output.cjs');

const profile=mkdtempSync(path.join(os.tmpdir(),'graphx-fades-'));
app.setPath('userData',profile);
app.on('window-all-closed',()=>{});
async function wait(read,why){
  const end=performance.now()+6500;
  do {const value=await read();if(value)return value;await sleep(5);} while(performance.now()<end);
  throw Error(why);
}
// Compare identical floating-point samples through the stock graph and the current zero-fade path.
async function compareZero(){
  const {DeckAudio}=await import('/deck-audio.mjs');
  async function render(legacy){
    const context=new OfflineAudioContext(2,8192,48000);
    const input=context.createBuffer(2,8192,48000);
    for(let i=0;i<8192;i++){
      input.getChannelData(0)[i]=.3*Math.sin(i/17);
      input.getChannelData(1)[i]=.2*Math.cos(i/29);
    }
    const source=context.createBufferSource(), gain=context.createGain();
    source.buffer=input;gain.gain.value=.7;
    gain.connect(context.destination);
    if(legacy){
      const delay=context.createDelay(.501);delay.delayTime.value=.02;
      source.connect(delay).connect(gain);
    }else{
      const current=new DeckAudio(()=>{});
      current.context=context;current.source=source;current.gain=gain;
      current.resetDelay(20);
      if(current.fade)throw Error('Nœud de fondu présent sur le chemin par défaut.');
    }
    source.start();
    return context.startRendering();
  }
  const [before,after]=await Promise.all([render(true),render(false)]);
  let different=0;
  for(let ch=0;ch<2;ch++){
    const a=new Uint32Array(before.getChannelData(ch).buffer),b=new Uint32Array(after.getChannelData(ch).buffer);
    for(let i=0;i<a.length;i++) if(a[i]!==b[i])different++;
  }
  return {samples:16384,different};
}

async function verify(){
  const server=createServer({dataDir:path.join(profile,'show')});
  const base=await server.listen(), reader=await openDeckOutput(server,base), wc=reader.window.webContents;
  const state=()=>server.playout.snapshot();
  const send=(type,fields={})=>server.playout.command({type,sessionId:state().sessionId,generation:state().generation,requestId:randomUUID(),...fields});
  let packets=[];
  function pcm(event,p){if(event.sender===wc)packets.push(Buffer.from(p.pcm));}
  ipcMain.on('graphx:embedded-pcm',pcm);
  function rms(startMs,endMs){
    const data=Buffer.concat(packets);
    const start=Math.round(startMs*48),end=Math.round(endMs*48);
    assert.ok(data.length>=end*4,'Collecte PCM trop courte : '+data.length/192+' ms pour '+endMs+' ms.');
    let squares=0;
    for(let i=start;i<end;i++){const value=data.readInt16LE(i*4)/32768;squares+=value*value;}
    return Math.sqrt(squares/(end-start));
  }
  try{
    await wait(()=>state().audio.devices.some(x=>x.deviceId==='graphx:meter'),'Décodeur absent.');
    const bypass=await wc.executeJavaScript('('+compareZero.toString()+')()');
    assert.equal(bypass.different,0);
    const file=path.join(__dirname,'fixtures/playout/noir-rouge-son.mp4');
    const asset=await server.playout.import(createReadStream(file),'video/mp4','Mire 900 Hz.mp4',(await fs.stat(file)).size);
    server.playout.setEmbeddedAvailable(true); // No native output is reserved.
    await send('audio.set',{deviceId:'graphx:embedded',muted:false,gain:1});
    async function cue(opts={}){
      await send('playout.stop');
      await send('playout.cue',{assetId:asset.id,inMs:100,outMs:1100,...opts});
      await wait(()=>state().state==='Cued','CUE non confirmé.');
      packets=[];
      await sleep(45);assert.equal(packets.length,0);
    }
    async function full(opts={}){
      await cue(opts);await send('playout.take');
      await wait(()=>state().state==='Ended','Fin de lecture absente.');
      await sleep(35);const count=packets.length;await sleep(50);assert.equal(packets.length,count,'PCM résiduel en maintien.');
      return count;
    }
    const normal=await full();
    const reference=rms(400,540);
    assert.ok(reference>.02);
    const ratio=(start,end)=>Math.round(rms(start,end)/reference*1000)/1000;
    const faded=await full({fadeInMs:400,fadeOutMs:400});
    const levels=[[40,80],[150,190],[445,520],[720,760],[890,930]].map(([start,end])=>ratio(start,end));
    assert.ok(levels[0]<.35 && levels[1]>levels[0]+.12 && levels[1]<.69 && levels[2]>.93 &&
      levels[3]>.40 && levels[3]<.85 && levels[4]<.38 && levels[4]<levels[3]-.22,JSON.stringify(levels));
    await full({inMs:0,outMs:null,fadeInMs:900,fadeOutMs:900});
    const overlap=[ratio(90,140),ratio(555,620),ratio(1030,1080)];
    assert.ok(overlap[0]<.30 && overlap[1]>.52 && overlap[1]<.80 && overlap[2]<.30,JSON.stringify(overlap));
    await cue({inMs:0,outMs:1150,fadeInMs:800,fadeOutMs:300});
    await send('playout.take');await wait(()=>packets.length>=17,'Montée incomplète.');
    const beforePause=ratio(235,295);
    await send('playout.pause');await wait(()=>state().state==='Paused','Pause absente.');
    await sleep(40);const pausePackets=packets.length;await sleep(80);assert.equal(packets.length,pausePackets);
    packets=[];await send('playout.take');await wait(()=>packets.length>=8,'Reprise sans PCM.');
    const afterPause=ratio(80,125);
    assert.ok(afterPause>beforePause+.08 && afterPause<.86,JSON.stringify({beforePause,afterPause}));
    await send('audio.set',{muted:true});await sleep(45);
    const mutePackets=packets.length;await sleep(70);assert.equal(packets.length,mutePackets);
    await send('playout.pause');await wait(()=>state().state==='Paused','Pause après mute absente.');
    await send('playout.seek',{positionMs:900});await wait(()=>state().state==='Cued','Seek non confirmé.');
    await send('audio.set',{muted:false});packets=[];await send('playout.take');
    await wait(()=>packets.length>=8,'Seek sans PCM.');
    const afterSeek=[ratio(25,65),ratio(100,145)];
    assert.ok(afterSeek[0]>.40 && afterSeek[0]<.9 && afterSeek[1]<afterSeek[0]-.12,JSON.stringify(afterSeek));
    await send('playout.stop');await sleep(40);
    const stopPackets=packets.length;await sleep(90);assert.equal(packets.length,stopPackets);
    await send('playout.cue',{assetId:asset.id,outMs:null,fadeInMs:1800});
    await wait(()=>state().state==='Error','Fondu supérieur à la vraie durée accepté.');
    return {result:'PASS',date:new Date().toISOString(),runtime:process.versions.electron,sha256:asset.id,sampleRate:48000,
      packetFrames:960,defaultPath:bypass,referencePackets:normal,referenceRMS:reference,fadePackets:faded,
      inOut:{clipInMs:100,clipOutMs:1100,fadeInMs:400,fadeOutMs:400,windowsMs:[[40,80],[150,190],[445,520],[720,760],[890,930]],rmsRelative:levels},
      naturalEndOverlap:{durationMs:1200,fadeInMs:900,fadeOutMs:900,windowsMs:[[90,140],[555,620],[1030,1080]],rmsRelative:overlap},
      pauseResume:{beforePause,afterPause},seekIntoExit:{positionMs:900,rmsRelative:afterSeek},
      checks:['CUE et maintien en silence','Pause et reprise au niveau du PTS courant','MUTE et STOP immédiats sans queue de fondu',
        'Durée du fondu vérifiée sur le fichier lorsque OUT est ouvert','PCM récupéré en mémoire avant le périphérique']};
  }finally{ipcMain.removeListener('graphx:embedded-pcm',pcm);reader.close();await server.close();}
}

app.whenReady().then(async()=>{
  let code=0;
  try {const report=await verify();if(process.env.GRAPHX_FADE_REPORT)await fs.writeFile(process.env.GRAPHX_FADE_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
  catch(e){console.error(e);code=1;}
  finally{await fs.rm(profile,{recursive:true,force:true,maxRetries:3});app.exit(code);}
});
