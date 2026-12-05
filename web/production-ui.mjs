import {createStingerEditor} from './production-stingers.mjs';
const el=id=>document.getElementById(id);
let regie, deck, initialized=false, busy=false;
function options(select, choices, fallback='') {
  const serialized=JSON.stringify(choices);
  if(select.dataset.options===serialized)return;
  const previous=select.value||fallback;
  select.replaceChildren(...choices.map(([value,text])=>new Option(text,value)));
  if(choices.some(([value])=>value===previous))select.value=previous;
  select.dataset.options=serialized;
}
async function request(url, body) {
  const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const data=await response.json(); if(!response.ok)throw Error(data.error||response.statusText);return data;
}
const post=async(type,params={})=>{
  if(busy||!regie)return;
  busy=true;
  el('feedback').textContent='';
  try{regie=await request('/api/v2/production',{sessionId:regie.sessionId,requestId:crypto.randomUUID(),type,...params});paint();}
  catch(e){el('feedback').textContent=e.message;}
  finally{busy=false;}
};
const paintStingers=createStingerEditor(body=>request('/api/v2/production',body));
function returnFields(){
  const split=el('mode').value==='C',fixed=split && el('returnMode').value==='fixed';
  el('returnFields').hidden=!split;
  el('returnInputField').hidden=!fixed;
  el('returnInput').disabled=!fixed;el('returnInput').required=fixed;
}
function paint(){
  paintStingers(regie,deck);
  options(el('inspectAsset'),deck.assets.filter(a=>a.mime==='video/quicktime').map(a=>[a.id,a.name]));el('inspect').disabled=!el('inspectAsset').value;
  const p=regie.profile,s=regie.switcher,sim=s.kind==='simulation',m=regie.mode;
  const assets=[['','Coupe franche'],...deck.assets.map(a=>[a.id,a.name])];
  options(el('entry'),assets,p.entryAsset);options(el('exit'),assets,p.exitAsset);
  if(!initialized){el('mode').value=p.mode;el('auto').checked=p.autoReturn;el('clip').value=p.clipInput;
    el('entry').value=p.entryAsset;el('exit').value=p.exitAsset;el('entryCut').value=p.entryCutMs;el('exitCut').value=p.exitCutMs;
    el('returnMode').value=p.returnMode??'preview';el('returnInput').value=p.returnInput??'';initialized=true;returnFields();}
  const sources=(s.inputs||[]).filter(i=>i.id>0 && i.id<100000);
  const sourceKey=JSON.stringify(sources);
  if(el('returnSources').dataset.options!==sourceKey){
    el('returnSources').replaceChildren(...sources.map(i=>new Option(i.name,String(i.id))));
    el('returnSources').dataset.options=sourceKey;
  }
  const displays=regie.displays.filter(d=>!d.primary).map(d=>[d.id,d.label+' · '+d.width+' × '+d.height]);
  options(el('display'),displays.length?displays:[['','Aucun écran secondaire']],regie.displayId);
  el('openDisplay').disabled=!(m==='C'&&displays.length&&!regie.displayId&&!sim);
  el('closeDisplay').disabled=!regie.displayId;
  el('routeState').textContent='Mode actif '+m+' · Key & Fill '+(regie.keyFill.running?'actif':'arrêté')+' · Écran '+(regie.displayId?'réservé':'libre');
  const stale=s.receivedAt && Date.now()-s.receivedAt>1500;
  el('mixer').textContent=sim?'SIMULATION LOCALE':s.kind==='hardware-read-only'?(s.model+' · M/E 1 · '+(stale?'données anciennes':'lecture seule')):s.kind==='connecting'?'Connexion en cours…':'Mélangeur déconnecté';
  el('panel').hidden=!sim;el('pgm').textContent=stale?'—':s.program??'—';el('pvw').textContent=stale?'—':s.preview??'—';
  const clean=regie.cleanSDI||{devices:[]}, locked=clean.running||clean.starting;
  options(el('cleanDevice'),clean.devices.length?clean.devices.map(d=>[d.id,d.name]):[['','Aucune sortie propre disponible']]);
  const modes=clean.devices.find(d=>d.id===el('cleanDevice').value)?.modes||[];
  options(el('cleanFps'),modes.map(n=>[String(n),n.toLocaleString('fr-FR')+' i/s']),'50');
  el('sdiOpen').disabled=!(m==='C' && !sim && modes.length && !locked && !regie.displayId);
  el('sdiClose').disabled=!locked;
  el('routeState').textContent+=' · Sortie propre '+(clean.message||'libre');
  const metrics=regie.metrics;
  el('metrics').textContent=metrics?.sampledAt ? metrics.workingSetMiB+' Mio cumulés · '+metrics.processes.map(p=>p.type+' '+p.cpuPercent.toFixed(1)+' % CPU').join(' · ') : 'Mesures de processus disponibles sur le moteur macOS.';
  el('outputMetrics').textContent=[['Key & Fill',regie.keyFill],['Sortie propre',clean]].filter(([,route])=>route.running).map(([name,route])=>{
    const s=route.stats||{},counts=[name,(s.completed??0)+' callbacks',(s.late??0)+' tardifs',(s.dropped??0)+' perdus',(s.errors??0)+' erreurs'];
    if(s.bufferedVideoFrames>=0)counts.push(s.bufferedVideoFrames+' images en file');
    if(s.bufferedAudioFrames>=0)counts.push(s.bufferedAudioFrames+' trames audio en file');
    return counts.join(' · ');
  }).join(' / ');
  const qualification=regie.qualified || {};
  el('qArm').disabled=!qualification.available || qualification.armed || m!=='C' || s.kind!=='hardware-read-only' || !!regie.transition;
  el('qDisarm').disabled=!qualification.armed;
  el('qualification').textContent=qualification.armed?'Armé pour cette session · '+(qualification.profileId||'profil de régie'):qualification.reason||'Profil physique désarmé.';
  if(m==='C' && !sim && regie.autoReturn?.requested && regie.autoReturn.reason)
    el('qualification').textContent+=' · '+regie.autoReturn.reason;
  if(s.kind==='hardware-read-only'&&!stale){
    for(const [id,bus] of [['pgm',s.program],['pvw',s.preview]])el(id).textContent=s.inputs?.find(i=>i.id===bus)?.name??bus??'—';
  }
  const canTake=m!=='A'&&(m==='B'||sim||qualification.armed)&&deck.state==='Cued'&&deck.firstFrameReady&&regie.entrySoundReady!==false&&!regie.transition;
  const target=regie.returnTarget;
  el('returnDestination').hidden=m!=='C';
  el('returnDestination').textContent=target?'Retour · '+target.label+(regie.owned&&target.reason?' · '+target.reason:''):'';
  el('take').disabled=!canTake;el('return').disabled=!regie.owned||!!regie.transition||(m==='C' && !!target?.reason);el('abort').disabled=!regie.owned&&!regie.transition;
  el('deck').textContent=regie.soundError || (regie.entrySoundReady===false?'Préparation de la piste sonore du stinger':null) || regie.transition?.phase || (canTake?'Première image prête':deck.state==='Cued'?'Première image prête · vérifier le routage':'Lecteur · '+deck.state);
  el('log').replaceChildren(...regie.log.slice().reverse().map(e=>{const li=document.createElement('li');li.textContent=new Date(e.time).toLocaleTimeString()+' · '+e.message;return li;}));
}
async function refresh(){
  const started=performance.now();
  try{const [r,d]=await Promise.all([request('/api/v2/production'),request('/api/v2/state')]);if(regie&&regie.sessionId!==r.sessionId)initialized=false;regie=r;deck=d;paint();el('connection').textContent='Moteur connecté';el('controlLatency').textContent='Lecture des états du poste · '+Math.round(performance.now()-started)+' ms';}
  catch(e){regie=null;el('take').disabled=true;el('return').disabled=true;el('connection').textContent=e.message;el('controlLatency').textContent='Lecture des états interrompue.';}
  setTimeout(refresh,600);
}
window.addEventListener('graphx-stinger-settings',({detail:p})=>{
  el('entry').value=p.entryAsset;el('entryCut').value=p.entryCutMs;
  el('exit').value=p.exitAsset;el('exitCut').value=p.exitCutMs;
});
el('mode').addEventListener('change',returnFields);el('returnMode').addEventListener('change',returnFields);
el('routing').onsubmit=e=>{e.preventDefault();post('configure',{profile:{mode:el('mode').value,clipInput:Number(el('clip').value),entryAsset:el('entry').value,exitAsset:el('exit').value,entryCutMs:Number(el('entryCut').value),exitCutMs:Number(el('exitCut').value),autoReturn:el('auto').checked,
  returnMode:el('returnMode').value,returnInput:el('returnInput').value?Number(el('returnInput').value):null}});};
el('panel').onsubmit=e=>{e.preventDefault();post('sim.panel',{preview:Number(el('simPreview').value)});};
el('connect').onsubmit=e=>{e.preventDefault();post('atem.observe',{address:el('ip').value.trim()});};
for(const [id,type] of [['sim','sim.connect'],['disconnect','atem.disconnect'],['abort','transition.abort'],['closeDisplay','display.close']])el(id).onclick=()=>post(type);
el('take').onclick=()=>post('transition.in',{generation:deck.generation});
el('return').onclick=()=>post('transition.out',{generation:deck.generation});
el('cleanDevice').onchange=()=>{if(regie&&deck)paint();};
el('sdiOpen').onclick=()=>post('sdi.open',{deviceId:el('cleanDevice').value,fps:Number(el('cleanFps').value),withAudio:el('embedded').checked});
el('sdiClose').onclick=()=>post('sdi.close');
el('openDisplay').onclick=()=>post('display.open',{displayId:el('display').value});
refresh();

let inspected;
function drawSample(){
  if(!inspected)return;
  const n=Number(el('frame').value);
  el('alphaImage').src='/api/v2/stingers/'+inspected.id+'/'+n+'.png';
  const pts=inspected.frames[n];
  const zone=inspected.coverage?.find(r=>r.inMs<=pts && pts<r.outMs);
  el('alphaPTS').textContent='Image '+(n+1)+' / '+inspected.frames.length+' · '+Math.round(pts)+' ms · '+(zone?'Couverture 100 % de '+Math.round(zone.inMs)+' à '+Math.round(zone.outMs)+' ms':'Couverture incomplète');
}
el('inspect').onclick=async()=>{
  const id=el('inspectAsset').value;
  try{
    await request('/api/v2/production',{sessionId:regie.sessionId,requestId:crypto.randomUUID(),type:'stinger.inspect',assetId:id});
    inspected={id,...await request('/api/v2/stingers/'+id+'/manifest.json')};
    el('frame').max=inspected.frames.length-1;el('frame').value=0;el('frames').hidden=false;drawSample();
  }catch(e){el('feedback').textContent=e.message;}
};
el('frame').oninput=drawSample;
for(const [id,asset,cut] of [['useIn','entry','entryCut'],['useOut','exit','exitCut']]){
  el(id).onclick=()=>{if(inspected){el(asset).value=inspected.id;el(cut).value=Math.round(inspected.frames[Number(el('frame').value)]);}};
}
for(const [id,type] of [['sMute','safety.mute'],['sStop','safety.stop'],['sClear','safety.clear'],['sPanic','safety.panic'],['sDisable','safety.disable']]){
  el(id).onclick=async()=>{
    if(!regie)return;
    try{await request('/api/v2/production',{sessionId:regie.sessionId,requestId:crypto.randomUUID(),type});}
    catch(e){el('feedback').textContent=e.message;}
  };
}

el('qArm').onclick=()=>post('atem.armQualified');
el('qDisarm').onclick=async()=>{if(regie)try{await request('/api/v2/production',{sessionId:regie.sessionId,requestId:crypto.randomUUID(),type:'atem.disarmQualified'});}catch(e){el('feedback').textContent=e.message;}};
el('abort').onclick=async()=>{if(regie)try{await request('/api/v2/production',{sessionId:regie.sessionId,requestId:crypto.randomUUID(),type:'transition.abort'});}catch(e){el('feedback').textContent=e.message;}};
