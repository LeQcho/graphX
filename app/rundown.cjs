'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

function must(condition, message, status = 409) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

function cleanLabel(value) {
  must(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 200,
    'Le libellé doit comporter entre 1 et 200 caractères.', 422);
  return value.trim();
}
const titles={mute:'Couper le son programme',unmute:'Ouvrir le son programme',marker:'Poser un repère de conduite'};
const informative=kind=>kind==='note'||kind==='group';
const clipTarget=kind=>kind==='video'||kind==='transition.in';
const isTransition=kind=>kind==='transition.in'||kind==='transition.out';

function validFile(data) {
  must(data?.version === 1 && Array.isArray(data.entries) && data.entries.length <= 500, 'Conducteur invalide.');
  const ids = new Set();
  for (const e of data.entries) {
    must(typeof e.id === 'string' && e.id && !ids.has(e.id), 'Entrée de conducteur invalide.');
    ids.add(e.id);
    must(['graphic','video','transition.in','transition.out','audio','action','group','note'].includes(e.kind) && typeof e.skip === 'boolean', 'Type de top invalide.');
    cleanLabel(e.label);
    must(typeof e.notes === 'string' && e.notes.length <= 2000, 'Notes trop longues.');
    if (clipTarget(e.kind)||e.kind==='graphic') must(typeof e.targetId === 'string' && e.targetId, 'Cible de top manquante.');
    if (e.kind === 'graphic') must(typeof e.projectId === 'string' && e.projectId, 'Projet du graphique manquant.');
    if(e.kind==='audio')must(['mute','unmute'].includes(e.targetId),'Action audio inconnue.');
    if(e.kind==='action')must(e.targetId==='marker','Action locale inconnue.');
    if(e.group!==undefined)must(typeof e.group==='string' && e.group.length<=80,'Nom de groupe trop long.',422);
    if(e.plannedMs!==undefined)must(Number.isSafeInteger(e.plannedMs)&&e.plannedMs>=0&&e.plannedMs<=86400000,'Durée prévue invalide.',422);
  }
  return data.entries;
}

function createRundown({ dataDir, changed, playout, graphics, takeGraphic, production,record=()=>{} }) {
  const filename = path.join(dataDir,'rundown-v2.json');
  const sessionId = randomUUID();
  const receipts = new Map();
  let entries = [], epoch = 0, cursor = null, armed = null, previous = null;
  let controller = new AbortController(), busy = false, closed = false, issue = '', writable = true;
  let held=false,clockMs=0,clockStart=null,rundownTransition=null,marker=null,busyEpoch=null;
  const completed=new Map();
  const elapsed=()=>Math.floor(clockMs+(clockStart===null?0:performance.now()-clockStart));
  function stopClock(){clockMs=elapsed();clockStart=null;}
  try { entries = validFile(JSON.parse(fs.readFileSync(filename,'utf8'))); }
  catch (error) {
    if (error.code !== 'ENOENT') { writable = false; issue = 'Conducteur illisible. Restaurer rundown-v2.json depuis une sauvegarde.'; }
  }

  function publish() { epoch++; if (!closed) changed(); }
  function invalidate() {
    controller.abort(Error('Armement du conducteur annulé.'));
    controller = new AbortController();
    armed = null;
  }
  function graphicIdentity(entry) {
    const { project, transportToken,graphicsEpoch } = graphics();
    if (project.id !== entry.projectId) return null;
    const cue = project.cues.find(c => c.id === entry.targetId);
    if (!cue || cue.type === 'note') return null;
    const members = (cue.sceneCueIds || []).map(id => project.cues.find(c => c.id === id));
    return { token:transportToken, digest:createHash('sha256').update(JSON.stringify([cue,members,graphicsEpoch])).digest('hex') };
  }
  function gate(ignoreBusy=false) {
    if(held)return {ready:false,reason:'Conducteur en HOLD.'};
    if (!armed) return { ready:false, reason:issue || 'Armer un top.' };
    if (busy && !ignoreBusy) return { ready:false, reason:'Commande du conducteur en cours.' };
    const e = entries.find(e => e.id === armed.rowId);
    if (!e || e.skip) return { ready:false, reason:'Le top a changé.' };
    if(armed.control!==production.controlToken())return {ready:false,reason:'La régie ou le pupitre a changé. Réarmer le top.'};
    if(e.kind==='action')return {ready:true,reason:''};
    if (e.kind === 'graphic') {
      const current = graphicIdentity(e);
      const ready = current?.token === armed.token && current?.digest === armed.digest;
      return { ready, reason:ready ? '' : 'Le projet, le contenu ou le transport graphique a changé. Réarmer le top.' };
    }
    const deck = playout.snapshot();
    if (deck.sessionId !== armed.session || deck.generation !== armed.generation || deck.instanceId !== armed.instance ||
      (clipTarget(e.kind) && deck.assetId!==e.targetId)) {
      return { ready:false, reason:'Le clip cué a changé. Réarmer le top.' };
    }
    if(e.kind==='audio'){
      const current=JSON.stringify([deck.audio.deviceId,deck.audio.muted,deck.audio.delayMs]);
      if(current!==armed.audio)return {ready:false,reason:'La route audio a changé. Réarmer le top.'};
      try{
        if(e.targetId==='unmute')must(deck.decoderConnected && deck.audio.deviceId && deck.audio.devices.some(d=>d.deviceId===deck.audio.deviceId),'Choisir une destination programme disponible.');
        production.checkPlayout({type:'audio.set',muted:e.targetId==='mute'},true);
        return {ready:true,reason:''};
      }catch(error){return {ready:false,reason:error.message};}
    }
    if(isTransition(e.kind) && (e.kind==='transition.out' || deck.firstFrameReady)){
      try{production.prepareTransition(e.kind.slice(11),armed.generation,armed.control);return {ready:true,reason:''};}
      catch(error){return {ready:false,reason:error.message};}
    }
    if(e.kind==='video')try{production.checkPlayout({type:'playout.take'},true);}catch(error){return {ready:false,reason:error.message};}
    const ready = deck.state === 'Cued' && deck.firstFrameReady && deck.decoderConnected;
    return { ready, reason:ready ? '' : deck.error || (deck.state === 'Preparing' ? 'Attendre la première image du clip armé.' : 'Le clip doit être cué à nouveau.') };
  }
  function snapshot() {
    const plannedMs=entries.reduce((sum,e)=>sum+(e.skip||informative(e.kind)?0:e.plannedMs||0),0),elapsedMs=elapsed();
    const current=entries.find(e=>e.id===previous?.rowId);
    const currentElapsedMs=current?Math.max(0,elapsedMs-previous.elapsedMs):0;
    return { sessionId, epoch, entries, cursor, armedId:armed?.rowId || null, previous, busy,held,marker,
      completed:Object.fromEntries(completed),
      timing:{plannedMs,elapsedMs,remainingMs:Math.max(0,plannedMs-elapsedMs),running:clockStart!==null,
        current:current?{rowId:current.id,plannedMs:current.plannedMs||0,elapsedMs:currentElapsedMs,remainingMs:Math.max(0,(current.plannedMs||0)-currentElapsedMs)}:null},...gate() };
  }
  async function save(next) {
    must(writable, issue);
    validFile({version:1, entries:next});
    const tmp = filename + '.tmp';
    const contents = JSON.stringify({version:1, entries:next});
    await fs.promises.writeFile(tmp, contents, {mode:0o600});
    await fs.promises.rename(tmp,filename);
    entries = next;
  }

  function findRow(id) {
    const e = entries.find(e => e.id === id);
    must(e,'Top de conducteur introuvable.',404); return e;
  }
  async function edit(a) {
    const next = structuredClone(entries);
    if (a.type === 'add') {
      const { project } = graphics();
      let label = a.label, projectId = null, targetId = null;
      if (a.kind === 'graphic') {
        const cue = project.cues.find(c => c.id === a.targetId && c.type !== 'note');
        must(cue && a.projectId === project.id, 'Graphique absent du projet actif.',422);
        label ??= cue.label; targetId = cue.id; projectId = project.id;
      } else if (clipTarget(a.kind)) {
        const asset = playout.snapshot().assets.find(s => s.id === a.targetId);
        must(asset, 'Clip absent de la bibliothèque.',422);
        label ??= a.kind==='transition.in'?'Entrée · '+asset.name:asset.name; targetId = asset.id;
      } else if(a.kind==='transition.out')label??='Retour vers le Preview courant';
      else if(a.kind==='audio'||a.kind==='action'){targetId=a.targetId;label??=titles[targetId];}
      else must(informative(a.kind),'Type de top inconnu.',422);
      next.push({id:randomUUID(),kind:a.kind,targetId,projectId,label:cleanLabel(label),notes:a.notes??'',skip:false,
        ...(a.group===undefined?{}:{group:a.group}),...(a.plannedMs===undefined?{}:{plannedMs:a.plannedMs})});
    } else {
      const entry = findRow(a.id);
      const index = next.findIndex(e => e.id === entry.id);
      if (a.type === 'remove') next.splice(index,1);
      else if (a.type === 'move') {
        must([-1,1].includes(a.delta) && index+a.delta>=0 && index+a.delta<next.length,'Déplacement hors conducteur.');
        if(entry.kind==='group'){
          const following=next.findIndex((e,i)=>i>index && e.kind==='group');
          const end=following<0?next.length:following;
          if(a.delta>0)must(following>=0,'Dernier groupe du conducteur.');
          const block=next.splice(index,end-index);
          let insertion;
          if(a.delta<0)insertion=Math.max(0,next.findLastIndex((e,i)=>i<index&&e.kind==='group'));
          else{const followingEnd=next.findIndex((e,i)=>i>index&&e.kind==='group');insertion=followingEnd<0?next.length:followingEnd;}
          next.splice(insertion,0,...block);
        }else [next[index],next[index+a.delta]] = [next[index+a.delta],next[index]];
      } else {
        const updated = next[index];
        if (a.label !== undefined) updated.label = cleanLabel(a.label);
        if (a.notes !== undefined) updated.notes = a.notes;
        if (a.skip !== undefined) updated.skip = a.skip;
        if(a.group!==undefined)updated.group=a.group;
        if(a.plannedMs!==undefined)updated.plannedMs=a.plannedMs;
      }
    }
    await save(next);
    if (!entries.some(e => e.id === cursor)) cursor = null;
    if (armed && (armed.rowId===a.id || !next.some(e => e.id === armed.rowId && !e.skip))) invalidate();
  }
  async function arm(entry) {
    must(!held && !entry.skip && !informative(entry.kind),'Ce top est ignoré, informatif ou en HOLD.');
    invalidate(); cursor = entry.id;
    const control=production.controlToken();
    if (entry.kind === 'graphic') {
      const identity = graphicIdentity(entry); must(identity, 'Le graphique ou son projet a changé.');
      armed = { rowId:entry.id,control, ...identity };
      return;
    }
    const deck = playout.snapshot(), ownController = controller;
    if(!clipTarget(entry.kind)){
      armed={rowId:entry.id,control,generation:deck.generation,instance:deck.instanceId,session:deck.sessionId,
        audio:JSON.stringify([deck.audio.deviceId,deck.audio.muted,deck.audio.delayMs])};
      return;
    }
    const result = await playout.command({ type:'playout.cue', requestId:randomUUID(), sessionId:deck.sessionId,
      generation:deck.generation, assetId:entry.targetId });
    ownController.signal.throwIfAborted();
    must(result.playout.assetId===entry.targetId && result.playout.sessionId===deck.sessionId && result.playout.generation===deck.generation+1,
      'Le CUE du conducteur a été remplacé. Réarmer le top.');
    armed = { rowId:entry.id,control,generation:result.playout.generation, instance:result.playout.instanceId, session:result.playout.sessionId };
  }
  async function take(id) {
    const e = findRow(id);
    must(armed?.rowId === id && !e.skip, 'Le top demandé ne correspond plus au top armé.');
    const saved = armed, signal = controller.signal;
    const check=gate(true);must(check.ready,check.reason);
    if (e.kind === 'graphic') {
      function verify() {
        must(production.controlToken()===saved.control,'La régie a changé. Réarmer le top.');
        const live = graphicIdentity(e);
        must(armed === saved && live && live.token === saved.token && live.digest === saved.digest,
          'Le graphique a changé. Réarmer le top.');
      }
      verify();
      await takeGraphic({ id:e.targetId, token:saved.token, signal, verify });
    }else if(isTransition(e.kind)){
      rundownTransition=production.startPrepared(e.kind.slice(11),saved.generation,saved.control,signal);
    }else if(e.kind==='audio'){
      await playout.command({type:'audio.set',muted:e.targetId==='mute',requestId:randomUUID(),sessionId:saved.session,generation:saved.generation});
    }else if(e.kind==='action'){
      marker={rowId:id,label:e.label,time:Date.now()};
      record({kind:'rundown-marker',sessionId,...marker});
    }else {
      const deck = playout.snapshot();
      must(deck.sessionId === saved.session && deck.generation === saved.generation && deck.instanceId === saved.instance &&
        deck.assetId === e.targetId && deck.state === 'Cued' && deck.firstFrameReady, 'GO refusé. Attendre la première image du clip armé.');
      await playout.command({ type:'playout.take', requestId:randomUUID(), sessionId:saved.session,generation:saved.generation });
    }
    signal.throwIfAborted();
    if(clockStart===null)clockStart=performance.now();
    const at=elapsed();
    if(previous)completed.set(previous.rowId,Math.max(0,at-previous.elapsedMs));
    previous = { rowId:id, label:e.label, time:Date.now(),elapsedMs:at };
    if (armed === saved) invalidate();
  }
  async function perform(a) {
    if(['disarm','hold','stop'].includes(a.type)){
      invalidate();
      if(rundownTransition){production.cancelPrepared(rundownTransition);rundownTransition=null;}
      if(a.type==='hold'){stopClock();held=true;}
      if(a.type==='stop'){stopClock();clockMs=0;held=false;previous=null;cursor=null;marker=null;completed.clear();}
      publish();return;
    }
    must(!busy,'Commande de conducteur déjà en cours.');
    busyEpoch=epoch;busy = true; publish();
    try {
      if(a.type==='resume'){must(held,'Le conducteur est déjà actif.');held=false;if(previous)clockStart=performance.now();}
      else if (['add','remove','edit','move'].includes(a.type)) await edit(a);
      else if (a.type === 'arm') await arm(findRow(a.id));
      else if (a.type === 'go') await take(a.id);
      else {
        const start = entries.findIndex(e => e.id === cursor), direction = a.type === 'next' ? 1 : -1;
        let i = start + direction;
        while (i >= 0 && i < entries.length && (entries[i].skip || informative(entries[i].kind))) i += direction;
        must(entries[i],'Limite du conducteur atteinte.');
        await arm(entries[i]);
      }
    } finally { busy = false;busyEpoch=null;publish(); }
  }
  function command(a) {
    must(!closed && a && ['add','remove','edit','move','arm','next','previous','go','disarm','hold','resume','stop'].includes(a.type),
      'Commande de conducteur inconnue.',400);
    must(a.sessionId === sessionId,'Session du conducteur périmée.');
    must(typeof a.requestId === 'string' && /^[\w-]{1,80}$/.test(a.requestId),'Identifiant de commande requis.',400);
    const digest = JSON.stringify(Object.fromEntries(Object.entries(a).sort(([a],[b]) => a.localeCompare(b))));
    const duplicate = receipts.get(a.requestId);
    if (duplicate) { must(digest === duplicate.digest,'Identifiant de commande déjà utilisé.'); return duplicate.result; }
    must(a.epoch === epoch || (busy && a.epoch===busyEpoch && ['disarm','hold','stop'].includes(a.type)),
      'État du conducteur périmé. Vérifier le top armé.');
    const result = perform(a).then(() => ({ok:true,rundown:snapshot()}));
    receipts.set(a.requestId,{digest,result});
    if (receipts.size > 500) receipts.delete(receipts.keys().next().value);
    return result;
  }
  async function close() {
    closed = true; invalidate();
    if(rundownTransition)production.cancelPrepared(rundownTransition);
    await Promise.allSettled([...receipts.values()].map(item => item.result));
  }
  return { snapshot, command, close };
}

module.exports = { createRundown, validateRundownFile:validFile };
