'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function checkComposition({server,getImage,url}) {
  const regie=server.production, deck=server.playout, checks=[];
  const set=(type,params={})=>regie.command({type,...params,sessionId:regie.snapshot().sessionId,requestId:randomUUID()});
  const transport=(type,extra={})=>{
    const {generation,sessionId}=deck.snapshot();
    return deck.command({type,...extra,sessionId,generation,requestId:randomUUID()});
  };
  async function upload(file,mime) {
    const response=await fetch(url+'/api/v2/assets?name='+encodeURIComponent(path.basename(file)),
      {method:'POST',headers:{'Content-Type':mime},body:await fs.readFile(file)});
    const result=await response.json();assert.ok(response.ok,JSON.stringify(result));return result.asset.id;
  }
  async function wait(fn,explanation) {
    const stop=performance.now()+12000;
    while(performance.now()<stop){if(await fn())return;await sleep(35);}
    throw Error(explanation+' '+JSON.stringify({production:regie.snapshot().log,deck:deck.snapshot().state}));
  }
  const action=async body=>{
    const r=await fetch(url+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.ok(r.ok,await r.text());
  };
  function sample() {
    // At 192x108, inspect a point in the video picture, outside the lower third.
    const pixels=getImage().resize({width:192,height:108}).toBitmap();
    return pixels.subarray((54*192+96)*4,(54*192+96)*4+4);
  }
  const clip=await upload(path.join(__dirname,'fixtures/playout/noir-rouge-son.mp4'),'video/mp4');
  const stinger=await upload(path.join(__dirname,'../examples/Stinger-diagonale-25p.webm'),'video/webm');
  await transport('playout.stop');
  await action({type:'clear'});
  await set('configure',{profile:{mode:'B',entryAsset:stinger,exitAsset:stinger,entryCutMs:640,exitCutMs:640}});
  await assert.rejects(transport('playout.take'),/première image/);
  const title=server.state.project.cues.find(c=>c.type==='lowerthird');
  await action({type:'go',id:title.id});await sleep(700);
  const instance=server.state.live.find(i=>i.cue.id===title.id).key;
  await transport('playout.cue',{assetId:clip,inMs:505});
  await wait(()=>deck.snapshot().state==='Cued','CUE vidéo');
  assert.equal(sample()[3],0,'le clip préparé doit rester invisible');
  const prepared=deck.snapshot();
  assert.ok(prepared.firstFrameReady && prepared.framePtsMs<=505 && prepared.audio.muted);
  await set('transition.in',{generation:prepared.generation});
  await wait(()=>!regie.snapshot().transition && regie.snapshot().owned,'entrée sous stinger');
  await wait(()=>{const [b,g,r,a]=sample();return a===255&&r>150&&r>g*1.5&&r>b*1.5;},'image rouge sous les graphismes');
  assert.equal(server.state.live.find(i=>i.cue.id===title.id).key,instance);
  checks.push('Mode B: native held picture stays private in CUE, real opaque wipe at 640 ms gates GO, red clip underneath the existing graphic.');
  await set('transition.out',{generation:deck.snapshot().generation});
  await wait(()=>!regie.snapshot().transition&&deck.snapshot().state==='Idle'&&sample()[3]===0,'retour transparent sous stinger');
  assert.equal(server.state.live.find(i=>i.cue.id===title.id).key,instance);
  checks.push('Retiring the clip through the exit stinger restores transparency and preserves the on-air graphic instance.');
  // The first sample is transparent; a cut point there must leave the clip cued.
  await set('configure',{profile:{mode:'B',entryCutMs:0}});
  await transport('playout.cue',{assetId:clip});
  await wait(()=>deck.snapshot().state==='Cued','second CUE');
  await set('transition.in',{generation:deck.snapshot().generation});
  await wait(()=>!regie.snapshot().transition,'rejet de couverture');
  assert.match(regie.snapshot().message,/couvre pas/);
  assert.equal(deck.snapshot().state,'Cued');
  checks.push('An incomplete alpha wipe is rejected from the rendered pixels without consuming the cued clip.');
  await transport('playout.stop');
  const prores=await upload(path.join(__dirname,'fixtures/playout/stinger-4444.mov'),'video/quicktime');
  await set('configure',{profile:{mode:'B',entryAsset:prores,exitAsset:prores,entryCutMs:400,exitCutMs:400}});
  await transport('playout.cue',{assetId:clip,inMs:505});
  await wait(()=>deck.snapshot().state==='Cued','CUE avec stingers ProRes');
  await set('transition.in',{generation:deck.snapshot().generation});
  await wait(()=>!regie.snapshot().transition && regie.snapshot().owned && sample()[3]===255,'entrée ProRes 4444');
  await set('transition.out',{generation:deck.snapshot().generation});
  await wait(()=>!regie.snapshot().transition && deck.snapshot().state==='Idle' && sample()[3]===0,'sortie ProRes 4444');
  checks.push('ProRes 4444: the native decoder, preloaded alpha samples and 400 ms cut point drive a full entry and return on the graphics program.');
  await set('configure',{profile:{mode:'B',entryAsset:'',exitAsset:''}});
  const {BrowserWindow}=require('electron');
  const obs=new BrowserWindow({width:960,height:540,show:false,webPreferences:{offscreen:true,backgroundThrottling:false,contextIsolation:true,sandbox:true}});
  try{
    await obs.loadURL(url+'/obs.html');obs.webContents.startPainting();
    const observed=()=>obs.webContents.executeJavaScript("document.querySelector('canvas').getContext('2d').getImageData(200,830,1,1).data[3]");
    await wait(async()=>await observed()===255,'graphisme témoin sur OBS');
    const policies=Array(8).fill('keep');policies[title.layer-1]='hide';
    await transport('playout.configure',{assetId:clip,layerPolicies:policies});
    assert.deepEqual(deck.library.find(clip).layerPolicies,policies);
    await transport('playout.cue',{assetId:clip,inMs:505});
    await wait(()=>deck.snapshot().state==='Cued','CUE avec politique graphique');
    assert.equal(await observed(),255);
    await set('transition.in',{generation:deck.snapshot().generation});
    await wait(async()=>!regie.snapshot().transition && await observed()===0,'titre masqué sur OBS');
    await wait(()=>{
      const pixel=getImage().resize({width:192,height:108}).toBitmap().subarray((83*192+20)*4,(83*192+20)*4+4);
      return pixel[3]===255 && pixel[2]>150 && pixel[2]>pixel[1]*1.5;
    },'le clip rouge occupe la région du titre en B');
    await set('transition.out',{generation:deck.snapshot().generation});
    await wait(async()=>!regie.snapshot().transition && await observed()===255,'retour du même titre sur OBS');
    assert.equal(server.state.live.find(i=>i.cue.id===title.id).key,instance);
    checks.push('Une couche masquée laisse passer les pixels du clip en mode B, disparaît sur OBS graphique, puis retrouve son instance à la sortie.');
  }finally{obs.destroy();}
  await action({type:'clear'});
  await set('configure',{profile:{mode:'A',entryAsset:'',exitAsset:'',autoReturn:false}});
  return checks;
}
async function checkHeartbeat({server,renderer,url}) {
  const contents=renderer.webContents;
  async function until(predicate,reason){
    const deadline=performance.now()+9000;
    while(performance.now()<deadline){if(predicate())return;await sleep(50);}
    throw Error(reason);
  }
  await contents.executeJavaScript(`
    window.restoreGraphXFrameLoop=(()=>{
      const request=window.requestAnimationFrame;
      const pending=[];
      window.requestAnimationFrame=callback=>pending.push(callback);
      return ()=>{
        window.requestAnimationFrame=request;
        pending.forEach(callback=>window.requestAnimationFrame(callback));
      };
    })();
    true;
  `);
  try{
    await until(()=>!!server.status.render.error,'Le gel du compositeur doit déclarer une panne.');
    await sleep(1150);
    assert.match(server.status.render.error,/Signal de vie/);
    assert.equal(server.status.render.fps,0);
    const unavailable=await fetch(url+'/api/monitor.png');
    assert.equal(unavailable.ok,false);
    assert.match((await unavailable.json()).error,/Signal de vie/);
  }finally{
    await contents.executeJavaScript('window.restoreGraphXFrameLoop(); delete window.restoreGraphXFrameLoop;');
  }
  await until(()=>!server.status.render.error,'La reprise exige un signal de vie et une nouvelle image HD.');
  const monitor=await fetch(url+'/api/monitor.png');
  assert.equal(monitor.status,200);
  const {nativeImage}=require('electron');
  assert.deepEqual(nativeImage.createFromBuffer(Buffer.from(await monitor.arrayBuffer())).getSize(),{width:960,height:540});
  assert.equal(server.status.output.running,false);
  assert.equal(server.production.snapshot().qualified.armed,false);
}
module.exports={checkComposition,checkHeartbeat};
