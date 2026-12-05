'use strict';

// Run a real-time test in a disposable GraphX profile. No display, SDI or speaker is opened.
// node scripts/soak-playout.cjs <Electron-or-bundle-executable> <long-mp4> <seconds> <report.json>
const fs=require('node:fs/promises');
const {createReadStream}=require('node:fs');
const {spawn}=require('node:child_process');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const {setTimeout:sleep}=require('node:timers/promises');
const assert=require('node:assert/strict');

async function run(){
  const [executable,media,duration,reportPath]=process.argv.slice(2);
  if(!reportPath || !Number.isSafeInteger(Number(duration)) || duration<10)throw Error('Fournir binaire, MP4, durée en secondes et fichier de rapport.');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-endurance-'));
  const urlFile=path.join(dir,'url'),profile=path.join(dir,'profil');
  await fs.mkdir(profile);
  const fromSource=path.basename(executable)==='Electron';
  const child=spawn(path.resolve(executable),fromSource?[path.join(__dirname,'..')]:[],{env:{...process.env,
    GRAPHX_PORT:'49698',GRAPHX_NO_OPEN:'1',GRAPHX_DATA_DIR:profile,GRAPHX_URL_FILE:urlFile},stdio:['ignore','ignore','inherit']});
  let url,started,baseline,end,peak=0,intervalPeak=0,maxStep=0,lastPosition,progressPoints=0;
  let longestQuietMs=0,longestStillMs=0;
  const samples=[];
  const stats={result:'RUNNING',media:path.basename(media),startedUTC:new Date().toISOString(),targetSeconds:Number(duration),route:'48 kHz, bus de mesure interne, sorties matérielles fermées',samples};
  const save=async()=>{
    await fs.writeFile(reportPath+'.tmp',JSON.stringify(stats,null,2)+'\n');
    await fs.rename(reportPath+'.tmp',reportPath);
  };
  const request=async(route,body)=>{
    const response=await fetch(url+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(7000)}:{signal:AbortSignal.timeout(7000)});
    const result=await response.json();if(!response.ok)throw Error(route+' '+JSON.stringify(result));return result;
  };
  const state=()=>request('/api/v2/state');
  const command=async(type,params={})=>{const s=await state();return request('/api/v2/commands',{sessionId:s.sessionId,generation:s.generation,requestId:randomUUID(),type,...params});};
  try{
    for(let i=0;i<200&&!url;i++){if(child.exitCode!==null)throw Error('Le moteur a quitté.');url=await fs.readFile(urlFile,'utf8').catch(()=>null);if(!url)await sleep(100);}
    assert.ok(url);
    const mediaFile=createReadStream(media);
    const upload=await fetch(url+'/api/v2/assets?name=Endurance.mp4',{method:'POST',headers:{'Content-Type':'video/mp4'},body:mediaFile,duplex:'half'});
    assert.ok(upload.ok,await upload.clone().text());const {asset}=await upload.json();
    stats.mediaSHA256=asset.id;stats.mediaBytes=asset.bytes;
    for(let i=0;i<200;i++){
      const s=await state();
      if(s.decoderConnected && s.audio.devices.some(d=>d.deviceId==='graphx:meter')) break;
      await sleep(100);
    }
    await command('audio.set',{deviceId:'graphx:meter',muted:false,gain:1});
    await command('playout.cue',{assetId:asset.id});
    for(let i=0;i<200 && (await state()).state!=='Cued';i++)await sleep(80);
    const prepared=await state();
    assert.equal(prepared.firstFrameReady,true);assert.ok(prepared.durationMs>=duration*1000);
    assert.equal(prepared.audio.peak,0);assert.equal(prepared.audio.rms,0);
    await command('playout.take');
    for(let i=0;i<100 && (await state()).state!=='Playing';i++)await sleep(40);
    const initial=await state();assert.equal(initial.state,'Playing');
    baseline=initial.positionMs;lastPosition=baseline;started=performance.now();end=started+duration*1000;
    stats.version=(await request('/api/diagnostics')).version;stats.source=fromSource?'sources':'paquet';stats.firstFramePtsMs=prepared.framePtsMs;
    let lastProgress=started,lastSound=started,saveAt=started;
    while(performance.now()<end){
      const s=await state();
      assert.ok(['Playing','Ended'].includes(s.state),s.state+' '+s.error);
      assert.equal(s.instanceId,prepared.instanceId);
      assert.equal(s.audio.deviceId,'graphx:meter');
      assert.equal(s.audio.muted,false);
      const now=performance.now();
      longestStillMs=Math.max(longestStillMs,now-lastProgress);
      if(s.positionMs>lastPosition){maxStep=Math.max(maxStep,s.positionMs-lastPosition);lastProgress=now;lastPosition=s.positionMs;progressPoints++;}
      if(now-lastProgress>8000)throw Error('PTS sans progression pendant 8 s.');
      longestQuietMs=Math.max(longestQuietMs,now-lastSound);
      if(s.audio.peak>.02)lastSound=now;
      if(now-lastSound>120000)throw Error('Aucun signal audio mesuré pendant deux minutes.');
      peak=Math.max(peak,s.audio.peak);
      intervalPeak=Math.max(intervalPeak,s.audio.peak);
      if(now>=saveAt){
        const {output,render}=await request('/api/diagnostics');assert.ok(!output.running && !output.starting);
        assert.ok(!render.error,render.error);
        samples.push({elapsedSeconds:Math.round((now-started)/1000),ptsMs:s.positionMs,graphicsFps:render.fps,peak,intervalPeak,progressPoints});
        await save();saveAt=now+60000;intervalPeak=0;
      }
      await sleep(175);
    }
    const final=await state();
    stats.elapsedSeconds=(performance.now()-started)/1000;
    stats.mediaAdvanceMs=final.positionMs-baseline;stats.maximumObservedPollStepMs=maxStep;stats.peak=peak;stats.progressPoints=progressPoints;
    stats.longestQuietPollGapMs=Math.round(longestQuietMs);stats.longestUnchangedPositionPollGapMs=Math.round(longestStillMs);
    assert.ok(Math.abs(stats.elapsedSeconds*1000-stats.mediaAdvanceMs)<3000,'Progression du clip hors budget de 3 s sur le parcours.');
    assert.ok(peak>.02,'Aucun clic audio observé.');
    await command('playout.stop');
    stats.result='PASS';stats.finishedUTC=new Date().toISOString();await save();
  } catch(e){stats.result='FAIL';stats.error=e.message;stats.finishedUTC=new Date().toISOString();await save();throw e;}
  finally{
    const done=new Promise(resolve=>{if(child.exitCode!==null||child.signalCode)resolve();else child.once('exit',resolve);});
    child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),5000);await done;clearTimeout(timer);
    await fs.rm(dir,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
