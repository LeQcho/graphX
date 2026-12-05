'use strict';

const {ipcMain,app} = require('electron');
const {spawn} = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');
const fs = require('node:fs');
const {randomUUID}=require('node:crypto');
const {NativeOutput}=require('./native.cjs');

function attachProductionNative({server,screen,BrowserWindow,baseURL,graphicsWindow,deckWindow,outputBinary,graphicsOutput}) {
  const production=server.production;
  let external=null, selected=null, observer=null, cleanDevice=null, embedded=false;
  let cleanStatus={running:false,starting:false}, publishedAudio=false;
  const priming=new Map();
  let staged=null,lastCleanFrame=null,cleanFps=null,previousSound=null,cleanHeld=false;
  const clean=new NativeOutput(outputBinary,status=>{
    const wasHealthy=(cleanStatus.running || cleanStatus.starting) && !cleanStatus.error;
    cleanStatus={...status};
    const available=!!(status.running && !status.error && embedded);
    if(publishedAudio!==available){publishedAudio=available;server.playout.setEmbeddedAvailable?.(available);}
    if(wasHealthy && status.error)production.abort('Sortie vidéo propre interrompue.');
    if(!status.running && !status.starting)cleanDevice=null;
  });
  const fx = require('./stinger-audio.cjs').createStingerAudio({deckWindow,playout:server.playout,
    failed:cause=>production.abort(cause),flush:()=>{if(publishedAudio)clean.pcm(Buffer.alloc(0));}});
  function deckLost(){
    const hold=production.decoderLost();
    abortStage({hold});
    if(!hold){closeDisplay();void clean.stop();}
  }
  function holdClean(){
    if(!clean.running || cleanHeld)return;
    // Keep the native scheduler repeating its last buffered frame across renderer restart.
    cleanHeld=true;
    clean.pcm(Buffer.alloc(0));
    fx.stop();
  }
  deckWindow.webContents.on('render-process-gone',deckLost);
  let measurements={sampledAt:null,processes:[],workingSetMiB:0};
  function sampleProcesses(){
    const processes=app.getAppMetrics().map(p=>({type:p.type,cpuPercent:p.cpu.percentCPUUsage,workingSetMiB:Math.round(p.memory.workingSetSize/1024)}));
    measurements={sampledAt:Date.now(),processes,workingSetMiB:processes.reduce((sum,p)=>sum+p.workingSetMiB,0),gpuFeatures:app.getGPUFeatureStatus()};
  }
  const cleanHealth=setInterval(()=>{clean.checkHealth();sampleProcesses();},1000);
  cleanHealth.unref();
  const devices=()=>server.status.hardware?.devices||[];
  function separate(first,second) {
    if(!first || !second)return;
    const a=devices().find(d=>d.id===first),b=devices().find(d=>d.id===second);
    if(!a || !b || a.id===b.id || !a.groupId || !b.groupId || a.groupId===b.groupId)
      throw Error('Affecter deux périphériques physiques distincts à la sortie propre et à la paire Key & Fill.');
  }
  function cleanPaint(_,dirty,image){
    if(!cleanHeld && clean.running && image.getSize().width===1920 && image.getSize().height===1080){lastCleanFrame=image;clean.frame(image.toBitmap());}
  }
  function embeddedPCM(event,block){
    if(cleanHeld || !publishedAudio || event.sender!==deckWindow.webContents || event.senderFrame!==deckWindow.webContents.mainFrame || !(block?.pcm instanceof Uint8Array))return;
    const s=server.playout.snapshot();
    const belongs=block.effectId ? fx.playing(block.effectId) :
      s.sessionId===block.sessionId && s.generation===block.generation && s.state==='Playing';
    if(belongs && !s.audio.muted && s.audio.deviceId==='graphx:embedded')
      clean.pcm(block.pcm);
  }
  function transportChanged(deck) {
    if(!embedded || !clean.running){previousSound=null;return;}
    const sound={generation:deck.generation,muted:deck.audio.muted || deck.audio.deviceId!=='graphx:embedded',
      moving:deck.state==='Starting' || deck.state==='Playing'};
    if(previousSound && (sound.generation!==previousSound.generation ||
       (sound.muted && !previousSound.muted) || (!sound.moving && previousSound.moving)))clean.pcm(Buffer.alloc(0));
    previousSound=sound;
  }
  function startClean({deviceId,fps,withAudio}){
    if(clean.child || selected)throw Error('Libérer la sortie vidéo propre actuelle.');
    const d=devices().find(item=>item.id===deviceId);
    if(!d || d.internal || !d.cleanModes?.includes(fps) || deviceId.startsWith('index-'))
      throw Error('Aucun mode 1080p opaque compatible sur ce périphérique.');
    separate(server.state.project.settings.deviceId,deviceId);
    cleanDevice=deviceId;cleanFps=fps;lastCleanFrame=null;cleanHeld=false;embedded=withAudio===true;
    try{clean.start({role:'clean',deviceId,fps,embedded,levelA:server.state.project.settings.levelA});}
    catch(e){cleanDevice=null;embedded=false;throw e;}
  }
  const cleanSummary=()=>({...cleanStatus,deviceId:cleanDevice,embedded:publishedAudio,holding:cleanHeld && clean.running,
    ...(cleanHeld && clean.running && !cleanStatus.error?{message:'Dernière image maintenue · son coupé. Reprendre au pupitre puis libérer la sortie.'}:{}),
    devices:devices().filter(d=>!d.internal&&d.cleanModes?.length).map(d=>({id:d.id,name:d.name,modes:d.cleanModes}))});
  deckWindow.webContents.on('paint',cleanPaint);
  ipcMain.on('graphx:embedded-pcm',embeddedPCM);
  function send(command) {
    if(command.type==='stinger')fx.arm(command);
    if(command.type==='abort')fx.stop(command.id);
    if (!graphicsWindow.isDestroyed() && !graphicsWindow.webContents.isDestroyed())
      graphicsWindow.webContents.send('graphx:production',command);
  }
  function report(event,value) {
    if(event.sender!==graphicsWindow.webContents || event.senderFrame!==graphicsWindow.webContents.mainFrame || !value || typeof value.id!=='string')return;
    const prime=priming.get(value.id);
    if(prime && (value.type==='stingerReady'||value.type==='error')){prime(value);return;}
    fx.visual(value);
    if(value.type!=='sound')production.report(value);
  }
  const displays=()=>screen.getAllDisplays().map(d=>({id:String(d.id),label:d.label || 'Écran '+d.id,
    primary:d.id === screen.getPrimaryDisplay().id,width:d.size.width,height:d.size.height,rotation:d.rotation}));
  function routeFacts() {
    const route=(deviceId,fps,running)=>({deviceId,groupId:devices().find(d=>d.id===deviceId)?.groupId||null,fps,running});
    const settings=server.state.project.settings;
    const {deviceId,delayMs,muted,channelPair,channels,routeError}=server.playout.snapshot().audio;
    return {graphics:route(settings.deviceId,settings.fps,graphicsOutput.running && !server.status.output.error),
      clean:route(cleanDevice,cleanFps,clean.running && !cleanHeld && !cleanStatus.error),driverVersion:server.status.hardware?.driverVersion,
      audio:{deviceId,delayMs,muted,channelPair,channels,routeError}};
  }
  async function verifyPhysicalCover(hash,deadlineMs) {
    const deviceId=server.state.project.settings.deviceId;
    const event=await graphicsOutput.waitForPixels(hash,deadlineMs);
    if(!graphicsOutput.running || deviceId!==server.state.project.settings.deviceId)throw Error('La route graphique a changé.');
    return {...event,hash,deviceId,observedAtMs:Date.now()};
  }
  function abortStage({hold=false}={}) {
    const job=staged;
    if(!job)return;
    staged=null;clean.cancelMarker();
    if(!deckWindow.isDestroyed())deckWindow.webContents.send('graphx:deck-stage',{...job.command,type:'cancel',hold});
    job.reject?.(Error('Présentation du clip annulée.'));
  }
  async function stageCleanFirstFrame({generation,sessionId},deadlineMs) {
    abortStage();
    const s=server.playout.snapshot(),deviceId=cleanDevice;
    if(s.generation!==generation || s.sessionId!==sessionId || !s.firstFrameReady || s.state!=='Cued' || !clean.running)
      throw Error('Première image ou sortie propre indisponible.');
    const command={type:'stage',id:randomUUID(),generation,sessionId};
    const job=staged={command};
    const end=performance.now()+deadlineMs;
    try{
      const hash=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Préarmement du clip expiré.')),deadlineMs);
        job.reject=e=>{clearTimeout(timer);reject(e);};
        job.resolve=value=>{clearTimeout(timer);resolve(value);};
        deckWindow.webContents.send('graphx:deck-stage',command);
      });
      const remaining=Math.floor(end-performance.now());
      if(job!==staged || remaining<1)throw Error('Préarmement périmé.');
      const confirmed=clean.waitForPixels(hash,remaining);
      // A held frame can be static. Re-offer it to the scheduler when the pipe is available.
      const offer=()=>{if(lastCleanFrame && !clean.pending && job===staged)clean.frame(lastCleanFrame.toBitmap());};
      const pulse=setInterval(offer,25);let event;
      try{offer();event=await confirmed;}finally{clearInterval(pulse);}
      const state=server.playout.snapshot();
      if(job!==staged || deviceId!==cleanDevice || state.generation!==generation || state.state!=='Cued')throw Error('Le transport ou la route propre a changé.');
      return {...event,hash,deviceId,generation,sessionId,observedAtMs:Date.now()};
    }catch(error){if(job===staged)abortStage();throw error;}
  }
  function stagedEvent(event,value){
    if(event.sender!==deckWindow.webContents || event.senderFrame!==deckWindow.webContents.mainFrame || !staged || value?.id!==staged.command.id)return;
    if(value.error)staged.reject(Error(String(value.error)));
    else if(/^[a-f0-9]{64}$/.test(value.hash))staged.resolve(value.hash);
  }
  ipcMain.on('graphx:deck-staged',stagedEvent);
  function closeDisplay() {
    const win=external;
    external=null; selected=null;
    if (win && !win.isDestroyed()) win.destroy();
  }
  function lost() {
    if (!selected) return;
    if (!displays().some(d=>d.id===selected && !d.primary)) {
      closeDisplay(); production.abort('Écran indépendant perdu. Réserver la sortie de nouveau.');
    }
  }
  async function openDisplay(id) {
    if (external) throw Error('Une sortie écran est déjà réservée.');
    const d=screen.getAllDisplays().find(item=>String(item.id)===id && item.id!==screen.getPrimaryDisplay().id);
    if (!d) throw Error('Choisir un écran secondaire disponible en bureau étendu.');
    selected=id;
    const win=external=new BrowserWindow({...d.bounds,frame:false,show:false,backgroundColor:'#000000',focusable:false,
      movable:false,resizable:false,skipTaskbar:true,autoHideMenuBar:true,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false,sandbox:true}});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.on('closed',()=>{
      if(external===win){external=null;selected=null;production.abort('Sortie écran fermée.');}
    });
    try {
      await win.loadURL(baseURL+'/clean-output.html');
      if (external!==win || !displays().some(item=>item.id===id&&!item.primary)) throw Error('La destination écran a changé.');
      win.setBounds(d.bounds);
      win.setAlwaysOnTop(true,'screen-saver');
      win.setSimpleFullScreen(true);
      win.showInactive();
    } catch (e) { closeDisplay(); throw e; }
  }
  function disconnect() {
    const child=observer; observer=null;
    if(child)child.kill();
  }
  function observe(address,publish) {
    disconnect();
    const binary=app.isPackaged?path.join(process.resourcesPath,'bin/graphx-atem-observe'):path.join(__dirname,'../build/graphx-atem-observe');
    if(!fs.existsSync(binary))throw Error('Helper ATEM absent du paquet.');
    const child=observer=spawn(binary,[address],{stdio:['ignore','pipe','ignore']});
    const lines=readline.createInterface({input:child.stdout});
    lines.on('line',line=>{
      if(observer!==child)return;
      try { const data=JSON.parse(line);publish({...data,receivedAt:Date.now()}); } catch {}
    });
    child.on('error',()=>{if(observer===child){observer=null;publish(null);}});
    child.on('close',()=>{lines.close();if(observer===child){observer=null;publish(null);}});
  }
  async function prepareStinger(asset) {
    const manifest=await server.stingers.prepare(asset);
    const id=randomUUID();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{priming.delete(id);reject(Error('Préchargement des trames du stinger dépassé.'));},30000);
      priming.set(id,value=>{clearTimeout(timer);priming.delete(id);if(value.type==='stingerReady')resolve();else reject(Error(value.message||'Stinger indisponible.'));});
      send({type:'primeStinger',id,url:'/api/v2/stingers/'+asset.id+'/manifest.json'});
    });
    return manifest;
  }
  const lostRenderer=()=>{for(const pending of priming.values())pending({type:'error',message:'Moteur de composition perdu.'});};
  ipcMain.on('graphx:production-report',report);
  graphicsWindow.webContents.on('render-process-gone',lostRenderer);
  screen.on('display-removed',lost);screen.on('display-metrics-changed',lost);
  function cut(profile,intent,signal) {
    const binary=app.isPackaged?path.join(process.resourcesPath,'bin/graphx-atem-cut'):path.join(__dirname,'../build/graphx-atem-cut');
    return require('./atem-cut.cjs').createAtemCut({binary,dataDir:server.storage.dir,profile}).execute(intent,signal);
  }
  production.attach({graphicsFailure:()=>server.status.render?.error,prepareSound:fx.prepare,soundPrepared:fx.prepared,soundStatus:fx.snapshot,cut,routeFacts,verifyPhysicalCover,stageCleanFirstFrame,abortStage,holdClean,transportChanged,send,displays,metrics:()=>measurements,prepareStinger,confirmCover:hash=>graphicsOutput.waitForPixels(hash),cancelCover:()=>graphicsOutput.cancelMarker(),cleanSummary,startClean,stopClean:()=>clean.stop(),availableForKey:()=>separate(server.state.project.settings.deviceId,cleanDevice),displayId:()=>selected,keyFill:()=>server.status.output,openDisplay,closeDisplay,observe,disconnect,
    async close() {
      clearInterval(cleanHealth);fx.close();abortStage();ipcMain.removeListener('graphx:deck-staged',stagedEvent);
      ipcMain.removeListener('graphx:embedded-pcm',embeddedPCM);
      if(!deckWindow.isDestroyed()){deckWindow.webContents.removeListener('paint',cleanPaint);deckWindow.webContents.removeListener('render-process-gone',deckLost);}
      for(const pending of priming.values())pending({type:'error',message:'Régie arrêtée.'});
      disconnect();closeDisplay();ipcMain.removeListener('graphx:production-report',report);
      screen.removeListener('display-removed',lost);screen.removeListener('display-metrics-changed',lost);
      if(!graphicsWindow.isDestroyed())graphicsWindow.webContents.removeListener('render-process-gone',lostRenderer);
      await clean.stop();
    }
  });
}
module.exports={attachProductionNative};
