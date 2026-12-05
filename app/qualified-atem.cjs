'use strict';

const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {version}=require('../package.json');
const {benchProfile}=require('./atem-cut.cjs');

const SHA=/^[a-f0-9]{64}$/;
function need(ok,msg){if(!ok)throw Error(msg);}
function stamp(stat){return [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('/');}
function trustedStat(file,directory=false){
  const info=fs.lstatSync(file,{bigint:true});
  need(directory?info.isDirectory():info.isFile(),'Chemin de qualification irrégulier.');
  need((info.mode&0o022n)===0n && (typeof process.getuid!=='function'||info.uid===BigInt(process.getuid())||info.uid===0n),
    'La qualification doit appartenir au poste et interdire l’écriture aux autres utilisateurs.');
  return info;
}
function date(value){return typeof value==='string' && Number.isFinite(Date.parse(value)) && Date.parse(value)<=Date.now();}
function bounded(v,min,max){return Number.isSafeInteger(v)&&v>=min&&v<=max;}
function text(v){return typeof v==='string'&&v.trim().length>0&&v.length<=200;}
function ownerObservation(p,s,age){
  need(s?.kind==='hardware-read-only'&&Number.isFinite(s.receivedAt)&&Date.now()>=s.receivedAt&&Date.now()-s.receivedAt<=age,'Observation ATEM matérielle absente ou périmée.');
  need(s.model===p.model&&s.uniqueId===p.uniqueId&&s.address===p.address&&s.me===p.me,'Identité ou M/E différent de la fiche qualifiée.');
  need(Number.isSafeInteger(s.programChangeCount)&&s.programChangeCount>=0,'Notifications des changements Programme indisponibles.');
  need(s.backgroundOnly===true&&s.transitioning===false&&s.fadeToBlack===false&&s.previewTransition===false,'Vérifier BKGD seule, transition, FTB et Preview Transition.');
  need(Array.isArray(s.downstreamKeys)&&s.downstreamKeys.every(k=>k.tie===false&&k.transitioning===false),'DSK lié ou en transition.');
  for(const [role,key] of [['graphx',p.graphxDSK],['replay',p.replayDSK]]){
    const k=s.downstreamKeys[key.number-1];
    need(k&&k.number===key.number&&k.fill===key.fill&&k.key===key.key,'Patch du DSK '+role+' modifié.');
    if(role!=='graphx') continue;
    need(k.onAir===true&&k.masked===false&&k.inverse===key.inverse&&k.preMultiplied===key.preMultiplied&&
      Math.abs(k.gain-key.gain)<0.00001&&Math.abs(k.clip-key.clip)<0.00001,'DSK GraphX retiré ou réglages modifiés.');
  }
}
function routes(p,facts){
  need(facts&&facts.driverVersion===p.driverVersion,'Version Desktop Video différente de la fiche.');
  need(facts.audio?.deviceId===p.audio.deviceId && facts.audio.delayMs===p.audio.delayMs &&
    (facts.audio.channelPair??1)===(p.audio.channelPair??1) &&
    (p.audio.deviceId ? !facts.audio.routeError && facts.audio.channels>=2*(p.audio.channelPair??1) : facts.audio.muted===true),
    'Route, paire stéréo ou délai du son programme différent de la fiche.');
  for(const role of ['graphics','clean']){
    const actual=facts[role],saved=p[role];
    need(saved&&actual&&actual.running===true&&text(actual.deviceId)&&text(actual.groupId)&&
      actual.deviceId===saved.deviceId&&actual.groupId===saved.groupId&&actual.fps===saved.fps,
      'La route '+role+' ne correspond pas à la sortie SDI qualifiée.');
  }
  need(facts.clean.deviceId!==facts.graphics.deviceId&&facts.clean.groupId!==facts.graphics.groupId,
    'Deux ressources Desktop Video physiques distinctes sont requises.');
}

function validateApproval(q){
  need(q?.schema===1&&text(q.id)&&q.graphxVersion===version,'La fiche ne correspond pas à cette version de GraphX.');
  need(text(q.approvedBy?.regie)&&text(q.approvedBy?.son)&&date(q.approvedAt),'Validation datée de la régie et du son requise.');
  need(q.mode==='C'&&text(q.driverVersion)&&text(q.switcherFirmware)&&bounded(q.clipInput,1,99999),'Identité de régie incomplète.');
  need(typeof q.audio?.deviceId==='string' && q.audio.deviceId.length<=512 &&
    q.audio.deviceId!=='graphx:meter' && bounded(q.audio.delayMs,0,500) && bounded(q.audio.channelPair??1,1,16) &&
    (q.audio.deviceId && q.audio.deviceId!=='graphx:embedded' || (q.audio.channelPair??1)===1),'Routage audio programme et compensation requis.');
  q.switcher=benchProfile(q.switcher);
  for(const role of ['graphics','clean'])need(text(q[role]?.deviceId)&&text(q[role]?.groupId)&&
    Number.isFinite(q[role]?.fps)&&q[role].fps>0,'Sorties qualifiées incomplètes.');
  need(q.clean.deviceId!==q.graphics.deviceId&&q.clean.groupId!==q.graphics.groupId,'Deux interfaces physiques distinctes sont requises.');
  const b=q.budgets;
  need(b&&bounded(b.observationMaxMs,1,5000)&&bounded(b.presentationMaxMs,1,10000)&&
    bounded(b.cutMaxMs,1,5000)&&bounded(b.marginMs,1,5000)&&bounded(b.holdMaxMs,1,10000)&&
    b.cutMaxMs+b.marginMs < b.holdMaxMs,'Budgets mesurés manquants ou incompatibles.');
  for(const dir of ['in','out']){
    const s=q.transitions?.[dir];
    need(s&&['masked','direct'].includes(s.kind),'Transition qualifiée absente.');
    if(s.kind==='direct')continue;
    need(SHA.test(s.assetId)&&SHA.test(s.frameHash)&&bounded(s.cutMs,0,600000)&&
      bounded(s.startMs,0,s.cutMs)&&(s.endMs===null||bounded(s.endMs,s.cutMs+1,600000))&&
      bounded(s.ptsMs,0,s.cutMs+1)&&bounded(s.opaqueFromMs,0,s.ptsMs)&&
      bounded(s.opaqueToMs,s.cutMs+b.cutMaxMs+b.marginMs+1,600000),
      'Master, trame CUT ou fenêtre opaque qualifiée insuffisante.');
  }
  need(Array.isArray(q.captures)&&q.captures.length>0&&q.captures.length<=20,'Captures de banc manquantes.');
  const roles=new Set();
  for(const c of q.captures){
    need(c&&text(c.file)&&/^[^/\\]+$/.test(c.file)&&!['.','..','atem.json'].includes(c.file)&&
      SHA.test(c.sha256)&&date(c.recordedAt)&&Date.parse(c.recordedAt)<=Date.parse(q.approvedAt)&&Array.isArray(c.roles),'Capture non identifiée.');
    for(const role of c.roles)roles.add(role);
  }
  need(['program','key-fill','clean','audio'].every(r=>roles.has(r)),'Captures Program, Key/Fill, sortie propre et audio requises.');
  if(q.autoReturn!==undefined){
    need(typeof q.autoReturn?.enabled==='boolean','Autorisation du retour automatique invalide.');
    if(q.autoReturn.enabled)need(q.captures.some(c=>c.file===q.autoReturn.capture && c.roles.includes('program') && c.roles.includes('auto-return')),
      'Le retour automatique doit référencer sa capture Programme de fin de clip sur ce banc.');
  }
  return q;
}

function createQualifiedAtem(dataDir){
  const dir=path.join(dataDir,'qualification'),file=path.join(dir,'atem.json');
  let approved=null,reason='Qualification physique absente.',files=new Map(),epoch=0;
  function disarm(message){epoch++;approved=null;files=new Map();if(message)reason=message;}
  function snapshot(){return {available:fs.existsSync(file),armed:!!approved,profileId:approved?.id||null,reason:approved?'Profil physique armé.':reason};}
  async function arm(native,observation,clipInput){
    disarm('Vérification de la fiche de qualification.');
    const generation=epoch, checked=new Map();
    try{
      need(native?.routeFacts&&native?.stageCleanFirstFrame&&native?.verifyPhysicalCover&&native?.cut&&native?.abortStage,'Moteur de commutation physique indisponible.');
      need(!fs.existsSync(path.join(dataDir,'atem-rehearsal','pending.json')),'Réconcilier la transaction ATEM précédente au pupitre.');
      trustedStat(dir,true);
      const info=trustedStat(file);need(info.size<=131072n,'Fiche de qualification trop volumineuse.');
      checked.set(file,stamp(info));
      const q=validateApproval(JSON.parse(await fs.promises.readFile(file,'utf8')));
      need(q.clipInput===clipInput,'Entrée clip différente de la fiche.');
      for(const capture of q.captures){
        const source=path.join(dir,capture.file),stat=trustedStat(source);
        need(stat.size>0n,'Capture vide.');
        const wanted=stamp(stat), hash=crypto.createHash('sha256');
        for await(const data of fs.createReadStream(source)){need(generation===epoch,'Armement annulé.');hash.update(data);}
        need(hash.digest('hex')===capture.sha256&&stamp(trustedStat(source))===wanted,'Capture remplacée ou empreinte incorrecte.');
        checked.set(source,wanted);
      }
      need(generation===epoch && stamp(trustedStat(file))===checked.get(file),'La qualification a changé.');
      ownerObservation(q.switcher,observation(),q.budgets.observationMaxMs);routes(q,native.routeFacts());
      approved=q;files=checked;
    } catch(e){if(epoch===generation)disarm(e.code==='ENOENT'?'Fiche ou capture de qualification manquante.':e.message);throw Error(reason);}
  }
  function check(native,s,clipInput){
    need(approved,'Automatisation physique désarmée. Utiliser le pupitre.');
    ownerObservation(approved.switcher,s,approved.budgets.observationMaxMs);routes(approved,native.routeFacts());
    need(clipInput===approved.clipInput,'Entrée clip modifiée.');
    return approved;
  }
  function plan(native,s,clipInput,direction,selection){
    const q=check(native,s,clipInput);
    trustedStat(dir,true);
    for(const [f,v] of files)need(stamp(trustedStat(f))===v,'La fiche ou une capture a changé. Réarmer.');
    const config=q.transitions[direction];
    need(config.kind==='direct'? !selection.assetId : config.assetId===selection.assetId&&config.cutMs===selection.cutMs&&
      config.startMs===(selection.startMs||0)&&config.endMs===(selection.endMs??null),'Cette transition ou ses points ne sont pas qualifiés.');
    need(s.program!==s.preview&&s.inputs?.some(i=>i.id===s.preview)&&s.preview>0,'Preview courant invalide.');
    need(direction==='in'?s.preview===clipInput&&s.program!==clipInput:s.program===clipInput&&s.preview!==clipInput,
      'Le Program ou le Preview ne correspond pas au sens du CUT.');
    return {approval:q,config};
  }
  function presented(result,role,q,start,hash,tx){
    need(result && Number.isSafeInteger(result.hardwareTimeUs)&&result.hardwareTimeUs>0 && Number.isSafeInteger(result.tag)&&result.tag>0 &&
      Number.isFinite(result.observedAtMs)&&result.observedAtMs>=start&&result.observedAtMs<=Date.now()&&
      Date.now()-result.observedAtMs<=q.budgets.presentationMaxMs&&result.deviceId===q[role].deviceId&&
      SHA.test(result.hash)&&(!hash||result.hash===hash),'Présentation Desktop Video non confirmée pour '+role+'.');
    if(role==='clean')need(result.sessionId===tx.session&&result.generation===tx.generation,'Première image propre périmée.');
  }
  return {arm,disarm,snapshot,check,plan,presented,get armed(){return !!approved;},
    get permitsAutoReturn(){return approved?.autoReturn?.enabled===true;}};
}

module.exports={ createQualifiedAtem };
