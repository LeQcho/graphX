'use strict';

const { app, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {setTimeout:delay} = require('node:timers/promises');
const {createServer} = require('../app/server.cjs');
const {openDeckOutput} = require('../app/deck-output.cjs');

const profile=fs.mkdtempSync(path.join(os.tmpdir(),'graphx-qa-48k-'));
app.setPath('userData',profile);
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.on('window-all-closed',()=>{});
async function waitFor(fn,why) {
  const end=Date.now()+6500;
  while(Date.now()<end) {const v=await fn();if(v)return v;await delay(5);}
  throw Error(why);
}

async function offlinePairs() {
  const {connectStereoPair}=await import('/deck-audio.mjs');
  const cases=[];
  for(const [channels,pair] of [[2,1],[6,2],[8,4]]) {
    const ctx=new OfflineAudioContext(channels,512,48000);
    const stereo=ctx.createBuffer(2,512,48000);
    stereo.getChannelData(0).fill(.25);stereo.getChannelData(1).fill(-.5);
    const source=ctx.createBufferSource();source.buffer=stereo;
    connectStereoPair(ctx,source,channels,pair);source.start();
    const result=await ctx.startRendering();
    const samples=Array.from({length:channels},(_,ch)=>{
      const expected=ch===(pair-1)*2 ? 0.25 : ch===(pair-1)*2+1 ? -0.5 : 0;
      if(!result.getChannelData(ch).every(sample=>sample===expected))throw Error('Échantillon imprévu sur le canal '+(ch+1));
      return result.getChannelData(ch)[0];
    });
    cases.push({channels,pair,samples});
  }
  const ctx=new OfflineAudioContext(2,256,48000),source=ctx.createGain();
  try { connectStereoPair(ctx,source,2,2); } catch(error) { if(/indisponible/.test(error.message))return cases; throw error; }
  throw Error('Sélection hors limites acceptée.');
}

async function verify() {
  const server=createServer({dataDir:path.join(profile,'graphx')});
  const url=await server.listen(), reader=await openDeckOutput(server,url);
  const state=()=>server.playout.snapshot();
  const send=(type,params={})=>server.playout.command({requestId:randomUUID(),sessionId:state().sessionId,generation:state().generation,type,...params});
  const packets=[];
  const onPCM=(event,packet)=>{
    assert.equal(event.sender,reader.window.webContents);
    assert.ok(packet.pcm instanceof Uint8Array);
    assert.equal(packet.pcm.byteLength,960*2*2);
    assert.equal(packet.sessionId,state().sessionId);
    packets.push({...packet,pcm:Buffer.from(packet.pcm)});
  };
  ipcMain.on('graphx:embedded-pcm',onPCM);
  try{
    const pairs=await reader.window.webContents.executeJavaScript('('+offlinePairs.toString()+')()');
    await waitFor(()=>state().audio.devices.some(d=>d.deviceId==='graphx:meter'),'Bus de recette absent.');
    assert.ok(!state().audio.devices.some(d=>d.deviceId==='graphx:embedded'));
    const bytes=fs.readFileSync(path.join(__dirname,'fixtures/playout/noir-rouge-son.mp4'));
    const result=await fetch(url+'/api/v2/assets?name=audio.mp4',{method:'POST',headers:{'Content-Type':'video/mp4'},body:bytes});
    assert.equal(result.status,201);const {asset}=await result.json();
    await send('playout.cue',{assetId:asset.id});await waitFor(()=>state().state==='Cued','CUE non confirmé.');
    await send('audio.pfl',{deviceId:'graphx:meter',enabled:true});
    const pfl=await waitFor(()=>state().audio.pfl.peak>.01 && state().audio.pfl,'PFL sans PCM.');
    assert.equal(pfl.state,'Listening');assert.equal(state().state,'Cued');
    assert.equal(state().positionMs,0); assert.equal(state().audio.peak,0);assert.equal(packets.length,0);
    await assert.rejects(send('audio.set',{deviceId:'graphx:meter',muted:false}),/préécoute/);
    await send('playout.take');await waitFor(()=>state().state==='Playing','GO absent.');
    assert.equal(state().audio.pfl.state,'Off'); await send('playout.stop');

    server.playout.setEmbeddedAvailable(true); // Physical inventory and SDI delivery deliberately replaced by the test sink.
    async function record(delayMs,clipGain){
      await send('playout.configure',{assetId:asset.id,clipGain});
      await send('audio.set',{deviceId:'graphx:embedded',muted:false,gain:.5,delayMs});
      await send('playout.cue',{assetId:asset.id});await waitFor(()=>state().state==='Cued','CUE non confirmé.');
      const generation=state().generation;
      const before=packets.length;await delay(40);assert.equal(packets.length,before);
      await send('playout.take');await waitFor(()=>state().state==='Playing','GO sans lecture.');
      const levels=await waitFor(()=>state().audio.peak>.005 && state().audio,'Crête absente.');
      assert.ok(levels.leftPeak>.005 && levels.rightPeak>.005);
      await waitFor(()=>packets.filter(p=>p.generation===generation).length>=19,'Paquets PCM absents.');
      await send('playout.pause');await waitFor(()=>state().state==='Paused','Pause non confirmée.');
      await delay(50);const muted=packets.length;await delay(75);assert.equal(packets.length,muted);
      const audio=Buffer.concat(packets.filter(p=>p.generation===generation).map(p=>p.pcm));
      let onset=null,peak=0;
      for(let offset=0;offset<audio.length;offset+=4){
        const amplitude=Math.abs(audio.readInt16LE(offset))/32768;
        peak=Math.max(peak,amplitude);if(amplitude>.002 && onset===null)onset=offset/4;
      }
      assert.ok(onset!==null && peak>.005);await send('playout.stop');
      return {delayMs,clipGain,onsetFrames:onset,peak,packetFrames:960,sampleRate:48000};
    }
    const fast=await record(0,1), delayed=await record(100,.5);
    assert.ok(delayed.onsetFrames-fast.onsetFrames>3500 && delayed.onsetFrames-fast.onsetFrames<6200,
      'Écart du retard logiciel : '+JSON.stringify([fast,delayed]));
    assert.ok(delayed.peak/fast.peak>.42 && delayed.peak/fast.peak<.58,'Gain par clip attendu à −6 dB.');
    server.playout.setEmbeddedAvailable(false);
    assert.equal(state().audio.deviceId,'');assert.equal(state().audio.muted,true);
    await assert.rejects(send('audio.set',{deviceId:'graphx:embedded',muted:false}),/indisponible/);
    return {result:'PASS',runtime:'Electron '+process.versions.electron,route:'Collecte des paquets IPC avant le matériel',
      pflPeak:pfl.peak,pcm:[fast,delayed],pairesHorsLigne:pairs,checks:['Préécoute explicite sur un bus de mesure distinct. Le CUE reste tenu et le programme muet.',
        'GO arrête la préécoute. Les routes du casque et du programme ne peuvent pas se recouvrir.',
        'Paquets stéréo int16 LE de 960 frames. Gain global et gain par source. Délai mesuré dans le PCM.',
        'CUE et pause sans paquets programme. Perte de la route embarquée : mute et sélection révoquée.']};
  }finally{ipcMain.removeListener('graphx:embedded-pcm',onPCM);reader.close();await server.close();}
}

const watchdog=setTimeout(()=>app.exit(1),45000);
app.whenReady().then(verify).then(report=>{
  console.log(JSON.stringify(report,null,2));
  if(process.env.GRAPHX_AUDIO_REPORT)fs.writeFileSync(process.env.GRAPHX_AUDIO_REPORT,JSON.stringify(report,null,2)+'\n');
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);}).finally(()=>clearTimeout(watchdog));
