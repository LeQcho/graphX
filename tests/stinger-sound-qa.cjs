'use strict';

const {ipcMain}=require('electron');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');

// Real mix + worklet, intercepted at the PCM/DeckLink boundary. Never reserve or start a physical output.
async function testStingerSound({server,deckOutput,url,get,send,upload,until,eventually,clip,checks,samples}) {
  const local='/api/v2/production';
  const regie=()=>get(local);
  const post=async(type,body={})=>{
    const {sessionId}=await regie();
    const res=await fetch(url+local,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sessionId,requestId:randomUUID(),type,...body})});
    const result=await res.json();
    assert.equal(res.status,200,JSON.stringify(result));return result;
  };
  const audible=await upload('stinger-son-4444.mov','video/quicktime',
    await fs.readFile(path.join(__dirname,'fixtures/playout/stinger-son-4444.mov')));
  for (const direction of ['in','out']) await post('stinger.rule',{scope:'clip',target:clip.id,direction,
    selection:{assetId:audible.id,startMs:0,cutMs:400,endMs:960,sound:true,soundGain:.75}});
  await send('playout.configure',{assetId:clip.id,clipGain:0,fadeInMs:600,fadeOutMs:500});
  const pcm=[];
  function collect(event,b) {
    if(event.sender!==deckOutput.window.webContents || !(b?.pcm instanceof Uint8Array))return;
    const bytes=Buffer.from(b.pcm);
    assert.equal(bytes.length,3840);
    let peak=0;for(let i=0;i<bytes.length;i+=2)peak=Math.max(peak,Math.abs(bytes.readInt16LE(i)));
    pcm.push({id:b.effectId,peak,at:performance.now()});
  }
  ipcMain.on('graphx:embedded-pcm',collect);
  const original=server.production.report;
  let held=null;
  server.production.report=e=>{
    if(e.type==='covered'){held=e;return;}
    original(e);
  };
  server.playout.setEmbeddedAvailable(true);
  try{
    await send('audio.set',{deviceId:'graphx:embedded',muted:false,gain:.5,delayMs:0});
    await send('playout.cue',{assetId:clip.id});
    await until('Cued');
    assert.equal(pcm.length,0);
    const traces={};
    for (const direction of ['in','out']) {
      const current=await get('/api/v2/state');
      held=null;
      const tx=(await post('transition.'+direction,{generation:current.generation})).transition.id;
      const match=()=>pcm.filter(b=>b.id===tx && b.peak>500);
      await eventually(()=>match().length,'PCM positif du stinger '+direction+' avant CUT');
      await eventually(()=>held?.id===tx,'Couverture réelle du stinger sonore');
      await eventually(async()=>{
        const s=(await regie()).stingerSound;
        return s.id===tx && s.phase==='Held' && s.measured && s.peak<.0001 && s;
      },'Bus réellement silencieux sous couverture opaque');
      const count=match().length;
      await new Promise(resolve=>setTimeout(resolve,90));
      assert.equal(match().length,count);
      original(held);
      await eventually(()=>match().length>count,'Reprise sonore au PTS de révélation '+direction);
      await eventually(async()=>{const p=await regie();return !p.transition && p.owned===(direction==='in');},'Fin de la transition sonore');
      const rms=await eventually(async()=>{
        const v=(await regie()).stingerSound;
        return v.id===tx && v.phase==='Stopped' && v.measured && v.peak<.0001 && v;
      },'Silence mesuré après stinger');
      traces[direction]={pcmBeforeCut:count,pcmAfterCut:match().length-count,maxInt16:Math.max(...match().map(b=>b.peak)),rmsAfter:rms.rms};
    }
    await send('playout.cue',{assetId:clip.id});
    const cued=await until('Cued');
    const interrupted=(await post('transition.in',{generation:cued.generation})).transition.id;
    await eventually(()=>pcm.some(b=>b.id===interrupted && b.peak>500),'Son du stinger avant annulation');
    await post('transition.abort');
    await eventually(async()=>{const s=(await regie()).stingerSound;return s.phase==='Stopped' && s.measured && s.peak<.0001;},'Silence mesuré après annulation');
    const after=pcm.length;
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(pcm.length,after);
    assert.equal((await get('/api/v2/state')).state,'Cued');
    samples.sonStingers=traces;
    checks.push('Son de stinger ProRes préparé en PCM. Un seul bus stéréo 48 kHz : entrée et retour audibles, maintien au CUT et annulation silencieux, aucun redépart. Paquets mesurés avant le matériel.');
  }finally{
    server.production.report=original;ipcMain.removeListener('graphx:embedded-pcm',collect);
    server.playout.setEmbeddedAvailable(false);
    await send('playout.stop');
  }
}
module.exports={testStingerSound};
