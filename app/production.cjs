'use strict';

const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {isIPv4} = require('node:net');
const {blank,editRule,resolved} = require('./stinger-rules.cjs');

const modes = new Set(['A','B','C']);
const profileDefaults = {mode:'A', clipInput:5, entryAsset:'', exitAsset:'', entryCutMs:0, exitCutMs:0, autoReturn:false,returnMode:'preview',returnInput:null};
const ownsDeck = deck => ['Preparing','Starting','Playing','Pausing','Paused'].includes(deck.state);
function requireThat(value, message) { if (!value) throw Error(message); }
function validProfile(input) {
  requireThat(modes.has(input.mode), 'Mode de sortie inconnu.');
  for (const key of ['entryAsset','exitAsset']) requireThat(typeof input[key] === 'string' && input[key].length <= 128, 'Identifiant de stinger invalide.');
  for (const key of ['entryCutMs','exitCutMs']) requireThat(Number.isSafeInteger(input[key]) && input[key] >= 0 && input[key] <= 600000, 'Point de coupe invalide.');
  requireThat(Number.isSafeInteger(input.clipInput) && input.clipInput > 0 && input.clipInput < 100000, 'Entrée clip invalide.');
  requireThat(typeof input.autoReturn === 'boolean', 'Politique de retour invalide.');
  requireThat(['preview','previous','fixed'].includes(input.returnMode),'Destination de retour inconnue.');
  requireThat(input.returnInput===null || Number.isSafeInteger(input.returnInput) && input.returnInput>0 && input.returnInput<100000,'Entrée de retour invalide.');
  if(input.returnMode==='fixed')requireThat(input.returnInput && input.returnInput!==input.clipInput,'Choisir une entrée de retour distincte du clip.');
  return Object.fromEntries(Object.keys(profileDefaults).map(key=>[key,input[key]]));
}

function createClipLayers(state,changed) {
  function publish(){state.revision++;changed();}
  return {
    capture(policies){
      const entries=new Map();
      for(const row of state.live){
        const rule=policies?.[row.cue.layer-1];
        if(rule==='hide'||rule==='remove')entries.set(row.key,rule);
      }
      return entries;
    },
    apply(token,entries){
      if(!entries?.size)return false;
      let updated=false,hidden=false;
      state.live=state.live.filter(row=>{
        const rule=entries.get(row.key);
        if(rule==='remove'){updated=true;return false;}
        if(rule==='hide'){row.hiddenForClip=token;hidden=true;updated=true;}
        return true;
      });
      if(updated)publish();
      return hidden;
    },
    release(token){
      let updated=false;
      for(const row of state.live)if(row.hiddenForClip===token && !row.exitingAt){
        delete row.hiddenForClip;updated=true;
      }
      if(updated)publish();
    }
  };
}
function createProduction({dataDir,getPlayout,clearGraphics,stopKeyFill,clipLayers,changed=()=>{},record=()=>{}}) {
  const filename = path.join(dataDir,'production-v2.json'), sessionId = randomUUID();
  let profile = {...profileDefaults}, native = null, active = null, owned = null, simulated = null;
  let observed = null, revision = 0, message = '', serial = Promise.resolve(), observerGeneration = 0;
  let closed = false, autoPending = false, safetyEpoch=0, configuring=false;
  const results = new Map(), log = [];
  try {
    profile = validProfile({...profileDefaults,...JSON.parse(fs.readFileSync(filename))});
  } catch (e) { if (e.code !== 'ENOENT') message = 'Profil de sortie illisible. Mode Graphics Only utilisé.'; }
  // Routes and authorisations must be acquired again after each launch.
  let mode = 'A';
  const qualified=require('./qualified-atem.cjs').createQualifiedAtem(dataDir);
  let clipMayBeExposed=false, failedDeckGeneration=null, controlEpoch=0, observerAddress='',lastClipSource=null;
  const controlToken=()=>sessionId+'/'+safetyEpoch+'/'+controlEpoch;
  let layerSession=null;
  function releaseLayers(){
    if(!layerSession)return;
    const token=layerSession.token;layerSession=null;clipLayers.release(token);
  }
  function applyLayers(tx){
    releaseLayers();
    if(tx.direction==='in' && clipLayers?.apply(tx.id,tx.graphics)){
      layerSession={token:tx.id,physical:tx.physical,generation:tx.generation,session:tx.session};
    }
  }
  function reconcileLayers(deck){
    if(!layerSession || active?.direction==='out')return;
    if(layerSession.physical){
      if(observed?.kind==='hardware-read-only' && observed.program!==profile.clipInput)releaseLayers();
    }else if(deck.state==='Idle' || deck.state==='Error' || deck.sessionId!==layerSession.session ||
      (deck.generation!==layerSession.generation && ['Starting','Playing'].includes(deck.state)) ||
      (mode==='C' && simulated?.program!==profile.clipInput))releaseLayers();
  }
  function freshDeck(){return getPlayout().snapshot();}
  function checkPlayout(a,inspectOnly=false){
    // A private cue owns no Program surface, audio route, M/E or transition.
    if(a.type==='playout.cueNext' || a.type==='playout.cancelNext')return;
    if(a.type==='playout.promoteNext' || a.type==='playout.takeNext'){
      requireThat(!configuring && !active && !owned && !exposed(),
        'Rendre le direct et terminer la transition avant de charger le suivant.');
      if(mode==='C'){
        requireThat(a.type==='playout.promoteNext','En mode Split, charger le suivant puis utiliser la transition de régie.');
        const bus=simulated || observed;
        const age=Date.now()-(bus?.receivedAt ?? 0);
        requireThat(simulated || bus?.kind==='hardware-read-only' && age>=0 && age<=1000,
          'Attendre un tally Programme récent confirmant le retour au direct.');
        requireThat(Number.isSafeInteger(bus.program) && bus.program!==profile.clipInput && bus.transitioning===false,
          'Le clip est exposé ou la transition de régie est en cours.');
      }
      return;
    }

    if(simulated && a.type==='audio.set'){
      const settings={...freshDeck().audio,...a};
      requireThat(settings.muted || settings.deviceId==='graphx:meter','Le simulateur utilise le bus de mesure ou le silence.');
    }
    if(qualified.armed || active?.physical || exposed()){
      if(a.type==='audio.set' && (a.deviceId!==undefined || a.delayMs!==undefined || a.channelPair!==undefined)){
        const current=freshDeck().audio;
        requireThat((a.deviceId===undefined || a.deviceId===current.deviceId) && (a.delayMs===undefined || a.delayMs===current.delayMs) &&
          (a.channelPair===undefined || a.channelPair===(current.channelPair??1)),
          'Désarmer la régie physique avant de modifier le routage ou le délai du son.');
      }
      const inFlight=!!active?.physical || !!owned?.physical || exposed();
      const blocked=a.type==='playout.take' || a.type==='library.restore' || (inFlight&&
        (a.type.startsWith('playlist.') || a.type.startsWith('playout.') && a.type!=='playout.pause'));
      requireThat(!blocked,'La régie commande le départ ou maintient l’image Programme. Utiliser la transition ou reprendre au pupitre.');
      if(a.type==='playout.pause' && owned?.physical && owned.autoReturn && freshDeck().state==='Playing'){
        owned.autoReturn=false;note('Retour automatique annulé par la pause opérateur.');
      }
    }
    if(a.type==='audio.set' && !inspectOnly)controlEpoch++;
  }
  function trace(event,tx=active,details={}) {
    record({kind:'production',event,sessionId,mode,source:simulated?'simulation':observed?'atem-observed':'local',
      transactionId:tx?.id??null,direction:tx?.direction??null,generation:tx?.generation??null,
      program:(observed||simulated)?.program??null,preview:(observed||simulated)?.preview??null,...details});
  }
  function note(text) {
    message = text;
    trace('state',active,{message:text});
    log.push({time:new Date().toISOString(),message:text});
    if (log.length > 80) log.shift();
    revision++;
    if (!closed) changed();
  }
  function rules() { return getPlayout().library?.data.stingerRules; }
  function projectProfile() {
    const saved=rules()?.project;
    if (!saved) return profile;
    return {...profile,entryAsset:saved.in?.assetId || '',entryCutMs:saved.in?.cutMs || 0,
      exitAsset:saved.out?.assetId || '',exitCutMs:saved.out?.cutMs || 0};
  }
  let soundKey='',soundError='';
  function warmSounds(deck) {
    if (deck.state!=='Cued' || !native?.prepareSound) {soundKey='';soundError='';return;}
    const settings=['in','out'].map(d=>resolved(rules(),deck,d,projectProfile())).filter(s=>s.sound);
    const ids=[...new Set(settings.map(s=>s.assetId))];
    const key=deck.generation+'/'+ids.join(',');
    if(key===soundKey)return;
    soundKey=key;soundError='';
    for(const id of ids) {
      const asset=deck.assets.find(a=>a.id===id);
      if(asset && !native.soundPrepared(id))void native.prepareSound(asset).catch(e=>{if(soundKey===key)soundError=e.message;});
    }
  }
  function returnTarget(bus=observed || simulated,previous=owned?.previousProgram){
    const policy=profile.returnMode;
    const input=policy==='previous'?previous:policy==='fixed'?profile.returnInput:bus?.preview;
    const source=bus?.inputs?.find(item=>item.id===input);
    const name=source?.name ? source.name+' ('+input+')' : input!=null?'entrée '+input:'';
    const label={preview:'Preview courant',previous:'Programme avant le clip',fixed:'Source prédéfinie'}[policy];
    let unavailable='',reason='';
    if(policy!=='preview'){
      if(!Number.isSafeInteger(input) || input<=0 || input===profile.clipInput)unavailable='Source de retour indisponible.';
      else if(bus && bus!==simulated && !source)unavailable='Source de retour absente du mélangeur (entrée '+input+').';
      else if(bus?.preview!==input)reason='Placer '+name+' en Preview au pupitre avant le retour.';
    }
    return {policy,input:input??null,label:label+(name?' · '+name:''),reason:unavailable||reason,unavailable};
  }
  function cancelWrongPreview(){
    const tx=active;
    if(mode!=='C' || tx?.direction!=='out' || tx.controller?.signal.aborted || tx.dispatched || tx.confirmed || tx.phase==='Révélation' || (observed||simulated)?.program!==profile.clipInput)return;
    const target=returnTarget();
    if(target.policy==='preview' || !target.reason)return;
    clearTimeout(tx.timer);active=null;safetyEpoch++;
    tx.controller?.abort();native?.cancelCover?.();native?.send({type:'abort',id:tx.id});
    if(owned)owned.autoReturn=false;
    note('Retour annulé. '+target.reason+' Relancer manuellement.');
  }
  function automaticReturn(){
    const requested=profile.autoReturn,physical=mode==='C' && !simulated;
    const permitted=mode!=='A' && (!physical || qualified.permitsAutoReturn);
    const armed=!!(requested && permitted && owned?.autoReturn);
    let reason='Retour manuel sélectionné.';
    if(requested){
      if(!permitted)reason=physical?'Retour automatique verrouillé. Armer une fiche validée pour la fin de clip.':'Mode de sortie incompatible.';
      else if(active?.direction==='out')reason=mode==='C'?'Retour en cours · '+(active.returnAtCut||returnTarget()).label:'Retrait du clip en cours.';
      else if(armed)reason=mode==='C'?'Fin de clip armée · '+returnTarget().label:'Retrait du clip armé en fin de lecture.';
      else if(owned)reason='Retour automatique désarmé sur ce clip. Retour manuel disponible.';
      else reason='Retour automatique autorisé au prochain départ manuel.';
    }
    return {requested,permitted,armed,reason};
  }
  function snap() {
    return {sessionId,revision,mode,qualified:qualified.snapshot(),autoReturn:automaticReturn(),returnTarget:active?.returnAtCut||returnTarget(),profile:{...projectProfile()},stingerRules:rules() || blank(),stingerSound:native?.soundStatus?.() || null,soundError,
      entrySoundReady:!resolved(rules(),getPlayout().snapshot(),'in',projectProfile()).sound ||
        !!native?.soundPrepared?.(resolved(rules(),getPlayout().snapshot(),'in',projectProfile()).assetId),native:!!native,
      displays:native?.displays() || [],displayId:native?.displayId() || null,
      cleanSDI:native?.cleanSummary?.() || {running:false,starting:false,devices:[]},
      keyFill:native?.keyFill() || {running:false,starting:false},
      switcher:observed || (simulated ? {kind:'simulation',...simulated} : {kind:'disconnected'}),
      metrics:native?.metrics?.() || null,
      transition:active ? {id:active.id,direction:active.direction,phase:active.phase} : null,
      owned:!!owned,message,log:log.slice(-12)};
  }
  function abort(reason, force=false) {
    safetyEpoch++;
    const tx=active;
    qualified.disarm(reason);
    owned=null;
    if(tx){
      clearTimeout(tx.timer);
      tx.controller?.abort();
      native?.cancelCover?.();
      if(tx.physical){
        const risky=clipMayBeExposed || tx.dispatched || tx.confirmed || observed?.program===profile.clipInput;
        if(risky)retainExposure(observed);
        native?.abortStage?.({hold:risky});
        if(risky && !force && !closed && tx.stinger){
          tx.phase='Résultat à vérifier au pupitre';
          const remaining=Math.max(0,tx.holdUntil-Date.now());
          tx.timer=setTimeout(()=>{if(active===tx){active=null;native?.send({type:'abort',id:tx.id});note('Maintien de couverture terminé. Vérifier le Programme au pupitre.');}},remaining);
          tx.timer.unref?.();
          note(reason);return;
        }
      }
      active=null;
      native?.send({type:'abort',id:tx.id});
    }
    note(reason);
  }
  function exposed(){
    return clipMayBeExposed || !!(active?.physical && (active.dispatched||active.confirmed)) ||
      (mode==='C' && !simulated && observed?.program===profile.clipInput);
  }
  // Without a unique hardware ID, only the same observer connection can release the latch.
  const sourceOf=bus=>JSON.stringify([observerAddress,bus.me,bus.uniqueId||[bus.model,observerGeneration]]);
  function retainExposure(bus){
    clipMayBeExposed=true;
    if(Number.isSafeInteger(bus?.program))lastClipSource??=sourceOf(bus);
    getPlayout().protectEnd?.(true);
  }
  function releaseExposure(){
    clipMayBeExposed=false;lastClipSource=null;getPlayout().protectEnd?.(false);
  }
  function decoderLost(){
    const hold=exposed();
    if(hold){
      retainExposure(observed);
      native?.holdClean?.();
    }
    abort(hold?'Décodeur interrompu. Dernière image SDI maintenue, son coupé. Reprendre au pupitre.':
      'Décodeur interrompu. Réserver la sortie de nouveau.');
    return hold;
  }
  function assertHardwareStop(){
    requireThat(!exposed(),'Le clip peut être à l’antenne. Reprendre au pupitre ou désactiver explicitement les sorties.');
    if(qualified.armed || active?.physical)abort('Automatisation désarmée avant la libération de sortie.');
  }
  function graphicsRendererLost(){
    const tx=active;
    const hold=tx?.physical && tx.stinger && (tx.dispatched||tx.confirmed);
    abort('Composition graphique interrompue.');
    return hold?Math.max(0,tx.holdUntil-Date.now()):0;
  }
  function assertIdleRoutes() {
    requireThat(!active && !owned && !ownsDeck(getPlayout().snapshot()), 'Arrêter le lecteur et la transition avant de changer le routage.');
    const output = native?.keyFill();
    requireThat(!output?.running && !output?.starting && !native?.displayId() && !native?.cleanSummary?.().starting && !native?.cleanSummary?.().running, 'Libérer les sorties avant de changer le profil.');
  }
  function guard(direction, deck) {
    requireThat(mode !== 'A', 'Le mode Graphics Only ne possède pas de route vidéo de transition.');
    if (direction === 'in') requireThat(deck.state === 'Cued' && deck.firstFrameReady, 'CUE requis. La première image doit être acquittée.');
    else requireThat(owned && owned.instanceId === deck.instanceId && owned.generation === deck.generation, 'Le lecteur ou le réalisateur a repris la main.');
    if (mode === 'B') return;
    const bus=observed||simulated;
    if(bus && profile.returnMode!=='preview'){
      const target=returnTarget(bus,direction==='in'?bus.program:owned.previousProgram);
      requireThat(!target.unavailable,target.unavailable);
      if(direction==='out')requireThat(!target.reason,target.reason);
    }
    if(!simulated){
      qualified.check(native,observed,profile.clipInput);
      requireThat(direction!=='in' || (!deck.loop && deck.hold && deck.playlists?.find(l=>l.id===deck.selectedPlaylistId)?.mode==='manual'),
        'Pour le CUT qualifié, sélectionner le maintien en fin de clip et une playlist manuelle sans boucle.');
      return;
    }
    requireThat(!observed, 'Isoler le mélangeur physique de la simulation.');
    requireThat(!deck.audio || deck.audio.muted || deck.audio.deviceId==='graphx:meter','Couper la destination audio physique avant la simulation.');
    requireThat(!native?.displayId() && !native?.cleanSummary?.().starting && !native?.cleanSummary?.().running && !native?.keyFill()?.running && !native?.keyFill()?.starting, 'Isoler les sorties physiques avant une simulation.');
    requireThat(!simulated.tied && !simulated.transitioning && simulated.backgroundOnly, 'Transition ou sélection de clés incompatible sur le mélangeur simulé.');
    requireThat(simulated.program !== simulated.preview, 'Programme et Preview identiques.');
    if (direction === 'in') requireThat(simulated.preview === profile.clipInput && simulated.program !== profile.clipInput, 'Mettre le clip en Preview dans le simulateur.');
    else requireThat(simulated.program === profile.clipInput && simulated.preview !== profile.clipInput, 'Choisir la source de retour en Preview.');
  }
  function armDeadline(tx, delay) {
    clearTimeout(tx.timer);
    tx.timer = setTimeout(()=>{if (active === tx) abort('Transition interrompue. Délai de présentation dépassé.');}, delay);
    tx.timer.unref?.();
  }
  function reveal(tx) {
    if (active !== tx) return;
    tx.phase = 'Révélation';
    if (tx.stinger) { armDeadline(tx, 15000); native.send({type:'resume',id:tx.id}); }
    else finish(tx);
  }
  function finish(tx) {
    if (active !== tx) return;
    clearTimeout(tx.timer);
    trace('transition-finished',tx);
    active = null;
    note(tx.direction === 'in' ? 'Lecture engagée.' : 'Retour effectué.');
  }
  async function switchAtCover(tx) {
    if (active !== tx || tx.phase !== 'Couverture') return;
    try {
      const deck = getPlayout().snapshot();
      requireThat(deck.sessionId === tx.session && deck.generation === tx.generation && deck.instanceId === tx.instanceId, 'Le clip préparé a changé.');
      guard(tx.direction,deck);
      if(mode==='C' && tx.direction==='out')tx.returnAtCut=returnTarget();
      tx.phase = 'Transport';
      if(tx.physical){
        const {approval,config}=qualified.plan(native,observed,profile.clipInput,tx.direction,tx.selection);
        requireThat(tx.originalProgram===observed.program,'Le réalisateur a repris le Programme.');
        if(tx.direction==='in')requireThat(tx.cleanReady,'Première image propre non présentée.');
        if(config.kind==='masked')requireThat(tx.coverReady,'Trame opaque non présentée.');
        const now=Date.now(), {cutMaxMs,marginMs,holdMaxMs}=approval.budgets;
        if(!tx.holdUntil)tx.holdUntil=now+holdMaxMs;
        requireThat(now+cutMaxMs+marginMs<=tx.holdUntil,'Fenêtre de couverture restante insuffisante.');
        tx.destination=observed.preview;tx.dispatched=true;tx.phase='CUT en attente';
        const intent={transactionId:tx.id,expectedProgram:observed.program,expectedPreview:tx.destination,expiresAtMs:now+cutMaxMs};
        armDeadline(tx,Math.max(1,tx.holdUntil-now));
        trace('cut-requested',tx,{expectedProgram:intent.expectedProgram,expectedPreview:intent.expectedPreview});
        const outcome=await native.cut(approval.switcher,intent,tx.controller.signal);
        trace('cut-result',tx,{result:outcome.state});
        if(active!==tx || tx.controller.signal.aborted)return;
        if(outcome.state==='rejected'){tx.dispatched=false;throw Error(outcome.reason);}
        requireThat(outcome.state==='confirmed'&&outcome.program===tx.destination&&outcome.preview===tx.originalProgram,'CUT incertain. Vérifier les bus au pupitre.');
        tx.confirmed=true;tx.dispatched=false;
        if(tx.direction==='in')retainExposure(observed);
        const rest=now+cutMaxMs+marginMs-Date.now();
        if(rest>0)await require('node:timers/promises').setTimeout(rest,undefined,{signal:tx.controller.signal});
        if(active!==tx || tx.controller.signal.aborted)return;
        // A separate observer must also see the destination. Never take the clip on a stale pre-CUT snapshot.
        const until=Math.min(tx.holdUntil,Date.now()+approval.budgets.observationMaxMs);
        const confirmedByObserver=()=>observed?.program===tx.destination && observed.programChangeCount===tx.originalChanges+1;
        while(!confirmedByObserver() && Date.now()<until)
          await require('node:timers/promises').setTimeout(15,undefined,{signal:tx.controller.signal});
        qualified.check(native,observed,profile.clipInput);
        requireThat(confirmedByObserver() && observed.receivedAt>=now && Date.now()<tx.holdUntil,
          'Destination non confirmée dans la fenêtre de maintien.');
        requireThat(freshDeck().generation===tx.generation && freshDeck().sessionId===tx.session,'Armement de lecture périmé après le CUT.');
        if(tx.direction==='out')releaseExposure();
      } else if (mode === 'C') [simulated.program,simulated.preview] = [simulated.preview,simulated.program];
      if (tx.direction === 'out') owned = null;
      await getPlayout().command({type:tx.direction === 'in'?'playout.take':'playout.stop',
        sessionId:tx.session,generation:tx.generation,requestId:tx.id},true);
      if (active !== tx) return;
      if (tx.direction === 'in') owned = {transactionId:tx.id,previousProgram:tx.originalProgram,session:tx.session,instanceId:tx.instanceId,generation:tx.generation,
        physical:tx.physical,exitSelection:tx.exitSelection,autoReturn:profile.autoReturn && (!tx.physical || qualified.permitsAutoReturn)};
      armDeadline(tx,5000);
      if (mode === 'B') {
        tx.phase = 'Présentation';
        native.send({type:'waitDeck',id:tx.id,visible:tx.direction === 'in'});
      } else {applyLayers(tx);reveal(tx);}
    } catch (e) { if (active === tx && !tx.controller?.signal.aborted) abort(e.message); }
  }
  function prepareTransition(direction,expected,token){
    if(token!==undefined)requireThat(token===controlToken(),'La régie ou le pupitre a changé. Réarmer le top.');
    requireThat(!closed && !configuring && ['in','out'].includes(direction),'Régie indisponible pour cette transition.');
    requireThat(!active,'Une transition est déjà en cours.');
    const renderError=native?.graphicsFailure?.();
    requireThat(!renderError,renderError);
    const deck = getPlayout().snapshot();
    requireThat(expected === deck.generation,'Le média préparé a changé.');
    guard(direction,deck);
    const selection=direction==='out' && owned?.exitSelection || resolved(rules(),deck,direction,projectProfile());
    const exitSelection=direction==='in' ? resolved(rules(),deck,'out',projectProfile()) : null;
    const stingerId=selection.assetId;
    const asset = deck.assets.find(item=>item.id === stingerId);
    if (stingerId) requireThat(asset && native, 'Stinger ou moteur graphique indisponible.');
    if (selection.sound) requireThat(native?.soundPrepared?.(asset.id),'Préparer la piste PCM du stinger dans les réglages de régie.');
    if (mode === 'B') requireThat(native,'La composition B requiert le moteur macOS.');
    const physical=mode==='C' && !simulated;
    const plan=physical?qualified.plan(native,observed,profile.clipInput,direction,selection):null;
    return {deck,selection,exitSelection,asset,physical,plan};
  }
  function begin(direction,expected,token) {
    const {deck,selection,exitSelection,asset,physical,plan}=prepareTransition(direction,expected,token);
    controlEpoch++;
    const tx = active = {id:randomUUID(),physical,selection,controller:physical?new AbortController():null,
      plan,originalProgram:mode==='C'?(observed||simulated).program:null,originalChanges:physical?observed.programChangeCount:null,holdUntil:0,direction,generation:deck.generation,session:deck.sessionId,
      instanceId:deck.instanceId,phase:'Couverture',stinger:!!asset,exitSelection,
      graphics:direction==='in'?clipLayers?.capture(deck.layerPolicies):null};
    note(direction === 'in' ? 'Transition d’entrée engagée.' : 'Retour engagé.');
    const {cutMs,startMs,endMs}=selection;
    armDeadline(tx,Math.min(600000,cutMs) + 10000);
    function playStinger(){
      if(active!==tx||tx.controller?.signal.aborted)return;
      if(asset){
        const sequence=asset.mime==='video/quicktime';
        native.send({type:'stinger',id:tx.id,url:sequence?'/api/v2/stingers/'+asset.id+'/manifest.json':asset.url,sequence,cutMs,startMs,endMs,assetId:asset.id,sound:!!selection.sound,soundGain:selection.soundGain??1});
      }else void switchAtCover(tx);
    }
    if(physical && direction==='in'){
      tx.phase='Préarmement sortie propre';
      const started=Date.now();
      native.stageCleanFirstFrame({sessionId:tx.session,generation:tx.generation},plan.approval.budgets.presentationMaxMs).then(proof=>{
        if(active!==tx || tx.controller.signal.aborted)return;
        qualified.plan(native,observed,profile.clipInput,direction,selection);
        qualified.presented(proof,'clean',plan.approval,started,null,tx);
        requireThat(freshDeck().generation===tx.generation && observed.program===tx.originalProgram,'Le bus ou le média a changé.');
        trace('clean-frame-presented',tx,{hardwareTimeUs:proof.hardwareTimeUs,hash:proof.hash});
        tx.cleanReady=true;tx.phase='Couverture';playStinger();
      }).catch(e=>{if(active===tx&&!tx.controller.signal.aborted)abort(e.message);});
    }else playStinger();
    return tx.id;
  }
  function report(e) {
    const tx = active;
    if (!tx || tx.id !== e.id) return;
    if (e.type === 'error') abort(String(e.message || 'Erreur de présentation.'));
    else if (e.type === 'covered' && tx.phase === 'Couverture') {
      if(tx.physical){
        const {approval,config}=tx.plan, start=Date.now();
        if(config.kind!=='masked'||e.hash!==config.frameHash||e.ptsMs!==config.ptsMs){abort('Trame du stinger différente de la calibration.');return;}
        tx.phase='Confirmation de sortie';
        native.verifyPhysicalCover(e.hash,approval.budgets.presentationMaxMs).then(proof=>{
          if(active!==tx||tx.controller.signal.aborted)return;
          qualified.presented(proof,'graphics',approval,start,config.frameHash,tx);
          trace('cover-frame-presented',tx,{hardwareTimeUs:proof.hardwareTimeUs,hash:proof.hash,ptsMs:e.ptsMs});
          tx.coverReady=true;tx.holdUntil=proof.observedAtMs+Math.min(config.opaqueToMs-config.cutMs,approval.budgets.holdMaxMs);
          tx.phase='Couverture';void switchAtCover(tx);
        }).catch(error=>{if(active===tx&&!tx.controller.signal.aborted)abort(error.message);});
      }else if (native?.keyFill()?.running) {
        tx.phase='Confirmation de sortie';
        native.confirmCover(e.hash).then(presentation=>{
          if(active!==tx || tx.phase!=='Confirmation de sortie')return;
          tx.phase='Couverture';
          note('Couverture confirmée par Desktop Video · '+presentation.hardwareTimeUs+' µs.');
          void switchAtCover(tx);
        }).catch(error=>{if(active===tx)abort(error.message);});
      } else void switchAtCover(tx);
    }
    else if (e.type === 'deckPainted' && tx.phase === 'Présentation'){applyLayers(tx);reveal(tx);}
    else if (e.type === 'ended' && tx.phase === 'Révélation') finish(tx);
  }
  function observe(value, generation) {
    if (generation !== observerGeneration || closed) return;
    const previous=observed;
    observed = value ? {...value,kind:'hardware-read-only'} : null;
    if(mode==='C' && !simulated && Number.isSafeInteger(observed?.program)){
      if(observed.program===profile.clipInput || (observed.transitioning && observed.preview===profile.clipInput)){
        retainExposure(observed);
      }else if(observed.transitioning===false && lastClipSource===sourceOf(observed) && (!active?.physical || active.confirmed || !active.dispatched)){
        releaseExposure();
      }
    }
    if(previous?.program!==observed?.program || previous?.preview!==observed?.preview ||
      previous?.programChangeCount!==observed?.programChangeCount)controlEpoch++;
    if(qualified.armed || active?.physical || owned?.physical){
      const tx=active;
      try{
        qualified.check(native,observed,profile.clipInput);
        const inFlight=tx?.physical && (tx.dispatched||tx.confirmed);
        const delta=observed.programChangeCount-(inFlight?tx.originalChanges:previous?.programChangeCount);
        // The bus read and the SDK event can arrive in either order. Both must agree before release.
        const expected=inFlight && delta>=0 && delta<=1 && (observed.program===tx.destination ||
          (observed.program===tx.originalProgram && previous?.program!==tx.destination));
        if(!expected && (previous?.program!==observed.program || delta!==0 || inFlight))
          throw Error('Reprise manuelle du Programme ATEM. Automatisation désarmée.');
        if(tx?.physical && !tx.dispatched&&!tx.confirmed && tx.direction==='in' && observed.preview!==profile.clipInput)
          throw Error('Le réalisateur a repris le Preview avant le CUT.');
      }catch(e){if(!tx?.controller?.signal.aborted)abort(e.message);}
    }
    cancelWrongPreview();
    if (!value) note('Observation ATEM interrompue.');
    else revision++;
  }
  async function checkStinger(asset,selection) {
    if (selection.sound) {
      requireThat(native?.prepareSound,'La piste sonore de stinger requiert le moteur macOS.');
      await native.prepareSound(asset);
    }
    if (asset.mime!=='video/quicktime') return;
    requireThat(native?.prepareStinger,'La préparation ProRes requiert le moteur macOS.');
    const m=await native.prepareStinger(asset);
    requireThat(m && (selection.endMs==null || selection.endMs<=m.durationMs) &&
      m.coverage.some(c=>selection.cutMs>=c.inMs && selection.cutMs<c.outMs),
      'Le point CUT doit tomber sur une plage entièrement opaque du master et OUT dans sa durée.');
  }
  async function act(a) {
    requireThat(!closed,'Régie arrêtée.');
    if(['configure','stinger.rule','sim.connect','sim.panel','atem.armQualified','sdi.open','display.open'].includes(a.type))controlEpoch++;
    switch (a.type) {
      case 'safety.clear': clearGraphics();break;
      case 'safety.mute':
      case 'safety.stop':
      case 'safety.disable':
      case 'safety.panic': {
        const panic=a.type==='safety.panic' || a.type==='safety.disable';
        if(a.type!=='safety.mute')abort('Conduite automatique interrompue.',panic);
        const deck=getPlayout(), current=()=>{const {sessionId,generation}=deck.snapshot();return {sessionId,generation,requestId:randomUUID()};};
        if(a.type==='safety.disable'){
          const errors=[];
          const attempt=async fn=>{try{await fn();return true;}catch(error){errors.push(error.message);return false;}};
          const [cleanOff,keyOff,displayOff]=await Promise.all([
            attempt(()=>native?.stopClean?.()),attempt(()=>stopKeyFill?.()),
            attempt(()=>native?.closeDisplay()),attempt(()=>{deck.cancelStandby?.();clearGraphics();}),
            (async()=>{await attempt(()=>deck.command({type:'audio.set',muted:true,...current()},true));
              await attempt(()=>deck.command({type:'playout.stop',...current()},true));})()
          ]);
          if(cleanOff && keyOff && displayOff){releaseExposure();releaseLayers();}
          if(errors.length){note('Désactivation demandée. '+errors.join(' · '));throw Error(message);}
          note('Sorties GraphX désactivées.');break;
        }
        if(panic){deck.cancelStandby?.();clearGraphics();}
        if(panic || a.type==='safety.mute')await deck.command({type:'audio.set',muted:true,...current()});
        if(panic || a.type==='safety.stop'){
          if(exposed()){
            await deck.command({type:'audio.set',muted:true,...current()},true);
            if(deck.snapshot().state==='Playing')await deck.command({type:'playout.pause',...current()},true);
            native?.abortStage?.({hold:true});note('Dernière image conservée. Reprendre le direct au pupitre.');break;
          }
          await deck.command({type:'playout.stop',...current()},true);
        }
        note({'safety.mute':'Audio programme coupé.','safety.stop':'Vidéo arrêtée.','safety.panic':'Retrait d’urgence effectué.','safety.disable':'Sorties GraphX désactivées.'}[a.type]);
        break;
      }
      case 'stinger.inspect': {
        assertIdleRoutes();
        const asset=getPlayout().snapshot().assets.find(v=>v.id===a.assetId);
        requireThat(native?.prepareStinger && asset?.mime==='video/quicktime','Sélectionner un stinger ProRes 4444.');
        await native.prepareStinger(asset);break;
      }
      case 'configure': {
        assertIdleRoutes();
        const epoch=safetyEpoch;
        const p = validProfile({...projectProfile(),...a.profile});
        if (p.mode === 'B') requireThat(native,'Le mode B requiert le moteur macOS.');
        for (const [id,cutMs] of [[p.entryAsset,p.entryCutMs],[p.exitAsset,p.exitCutMs]]) {
          if (!id) continue;
          const asset=getPlayout().snapshot().assets.find(a=>a.id===id);
          requireThat(asset,'Stinger absent de la bibliothèque.');
          await checkStinger(asset,{cutMs});
        }
        assertIdleRoutes();
        requireThat(epoch===safetyEpoch,'Configuration annulée par une commande de sécurité.');
        const tmp = filename+'.tmp';
        await fs.promises.writeFile(tmp,JSON.stringify(p),{mode:0o600});
        await fs.promises.rename(tmp,filename);
        const library = getPlayout().library;
        if (library) await library.update(index => {
          for (const [direction, assetKey, cutKey] of [['in','entryAsset','entryCutMs'],['out','exitAsset','exitCutMs']]) {
            const previous=index.stingerRules?.project?.[direction];
            if (!previous || previous.assetId!==p[assetKey] || previous.cutMs!==p[cutKey]) {
              editRule(index,{scope:'project',direction,selection:{assetId:p[assetKey],cutMs:p[cutKey]}});
            }
          }
        });
        profile = p;
        requireThat(epoch===safetyEpoch,'Profil sauvegardé, activation annulée par la sécurité.');
        mode = p.mode;
        native?.send({type:'route',mode});
        note('Profil de sortie appliqué.'); break;
      }
      case 'stinger.rule': {
        assertIdleRoutes();
        const epoch=safetyEpoch, library=getPlayout().library;
        requireThat(library,'Bibliothèque vidéo indisponible.');
        const selection=a.selection;
        if (selection?.assetId) {
          const asset=library.find(selection.assetId);
          requireThat(asset,'Master de stinger introuvable.');
          await checkStinger(asset,selection);
        }
        const check=()=>{ assertIdleRoutes(); requireThat(epoch===safetyEpoch,'Édition annulée par la sécurité.'); };
        check();
        await library.update(index=>editRule(index,a),{beforeCommit:check});
        note('Transition enregistrée dans la bibliothèque vidéo.');
        break;
      }
      case 'sdi.open':
        requireThat(!exposed(),'Rendre le direct au pupitre avant de réserver une sortie propre.');
        requireThat(native?.startClean && mode==='C' && !simulated && !active && !ownsDeck(getPlayout().snapshot()),'Sélectionner le mode Split, hors simulation, lecteur arrêté.');
        native.startClean(a);note('Ouverture de la sortie propre demandée.');break;
      case 'sdi.close':
        assertHardwareStop();abort('Sortie vidéo propre libérée.');await native?.stopClean?.();break;
      case 'display.open':
        requireThat(!exposed(),'Rendre le direct au pupitre avant de réserver un écran.');
        requireThat(!native?.cleanSummary?.().running && !native?.cleanSummary?.().starting,'Libérer la sortie vidéo propre.');
        requireThat(native && mode === 'C' && !simulated && !active,'Sélectionner le mode Split hors simulation.');
        requireThat(!ownsDeck(getPlayout().snapshot()),'Arrêter le lecteur avant de réserver un écran.');
        await native.openDisplay(a.displayId); note('Écran vidéo réservé.'); break;
      case 'display.close': assertHardwareStop();abort('Sortie écran libérée.');native?.closeDisplay();break;
      case 'sim.connect':
        assertIdleRoutes(); requireThat(!observed,'Déconnecter l’observation matérielle.');
        const bus=freshDeck().audio;
        requireThat(!bus || bus.muted || bus.deviceId==='graphx:meter','Couper la destination audio physique avant la simulation.');
        simulated = {program:1,preview:profile.clipInput,tied:false,transitioning:false,backgroundOnly:true};
        note('Simulateur ATEM local connecté.'); break;
      case 'sim.panel': {
        requireThat(simulated,'Simulateur inactif.');
        for (const k of ['program','preview']) if (Object.hasOwn(a,k)) requireThat(Number.isSafeInteger(a[k]) && a[k]>0 && a[k]<100000,'Source simulée invalide.');
        for (const k of ['backgroundOnly','tied','transitioning']) if (Object.hasOwn(a,k)) requireThat(typeof a[k] === 'boolean','Sélection simulée invalide.');
        if (a.program !== undefined && a.program !== simulated.program) abort('Reprise manuelle du Programme simulé.');
        for (const k of Object.keys(simulated)) if (Object.hasOwn(a,k)) simulated[k]=a[k];
        cancelWrongPreview();
        note('Pupitre simulé mis à jour.'); break;
      }
      case 'atem.armQualified': {
        requireThat(native && mode==='C' && !simulated && !active && !owned && !clipMayBeExposed,'Armement réservé à la régie physique Split hors transition.');
        const renderError=native.graphicsFailure?.();requireThat(!renderError,renderError);
        const epoch=safetyEpoch;
        await qualified.arm(native,()=>observed,profile.clipInput);
        requireThat(epoch===safetyEpoch,'Armement annulé.');
        note('Profil physique qualifié armé pour cette session.');break;
      }
      case 'atem.disarmQualified': abort('Automatisation physique désarmée par l’opérateur.');break;
      case 'atem.observe': {
        requireThat(native && !simulated && !active,'Désactiver la simulation avant la lecture matérielle.');
        requireThat(isIPv4(a.address || ''),'Adresse IPv4 du mélangeur requise.');
        abort('Nouvelle observation demandée.');
        const gen = ++observerGeneration;observerAddress=a.address;
        observed = {kind:'connecting',address:a.address};
        try { native.observe(a.address, value=>observe(value,gen)); } catch (e) { observed=null; throw e; }
        note('Connexion ATEM en lecture seule.'); break;
      }
      case 'atem.disconnect':
        ++observerGeneration; native?.disconnect(); observed=null; simulated=null; abort('Mélangeur déconnecté.'); break;
      case 'transition.in': begin('in',a.generation); break;
      case 'transition.out': begin('out',a.generation); break;
      case 'transition.abort': abort('Transition annulée par l’opérateur.'); break;
      default: throw Error('Commande de régie inconnue.');
    }
  }
  function command(input) {
    requireThat(input && input.sessionId === sessionId && typeof input.requestId === 'string' && /^[\w-]{1,100}$/.test(input.requestId),'Session ou identifiant de commande invalide.');
    const key = input.requestId, body = JSON.stringify(input);
    if (results.has(key)) {
      const cached=results.get(key);
      requireThat(cached.body === body,'Identifiant de commande réutilisé avec des paramètres différents.');
      return cached.result;
    }
    const epoch=safetyEpoch;
    const urgent=input.type==='atem.disarmQualified' || input.type==='atem.disconnect' || input.type==='transition.abort' || input.type?.startsWith('safety.');
    const result = urgent ? Promise.resolve(act(input)).then(snap) : serial.then(()=>{
      requireThat(epoch===safetyEpoch,'Commande annulée par la sécurité.');
      if(input.type!=='configure' && input.type!=='stinger.rule')return act(input);
      configuring=true;return act(input).finally(()=>{configuring=false;});
    }).then(snap);
    if(!urgent)serial = result.catch(()=>{});
    results.set(key,{body,result});
    if (results.size > 500) results.delete(results.keys().next().value);
    return result;
  }
  const clock = setInterval(()=>{
    if(layerSession)reconcileLayers(freshDeck());
    if(qualified.armed){
      try{qualified.check(native,observed,profile.clipInput);}
      catch(e){abort(e.message);return;}
    }
    if (!owned || active) return;
    const deck = getPlayout().snapshot();
    if (deck.sessionId!==owned.session || deck.generation !== owned.generation || deck.instanceId !== owned.instanceId || ['Error','Idle'].includes(deck.state)) {
      abort('Fin automatique désarmée. Le transport a changé.');
    } else if (owned.autoReturn && deck.state === 'Ended' && !autoPending) {
      owned.autoReturn=false;
      if(mode==='C' && profile.returnMode!=='preview' && returnTarget().reason){
        note('Fin de clip en maintien. '+returnTarget().reason+' Relancer manuellement.');return;
      }
      autoPending=true;
      try { begin('out',deck.generation); }
      catch (e) { abort(e.message); }
      finally { autoPending=false; }
    }
  },50);
  clock.unref?.();
  return {snapshot:snap,command,report,abort,decoderLost,graphicsRendererLost,assertHardwareStop,controlToken,prepareTransition,
    checkMediaRemoval(id){
      requireThat(!configuring,'Attendre la fin du réglage de la régie.');
      const current=projectProfile();
      const used=[current.entryAsset,current.exitAsset,active?.selection?.assetId,active?.exitSelection?.assetId,owned?.exitSelection?.assetId];
      requireThat(!used.includes(id),'Ce média sert de stinger. Remplace-le ou désactive sa transition dans Régie & sorties.');
    },
    startPrepared(direction,generation,token,signal){signal.throwIfAborted();return begin(direction,generation,token);},
    cancelPrepared(id){
      if(active?.id===id)abort('Transition annulée depuis le conducteur.');
      else if(owned?.transactionId===id && owned.autoReturn){owned.autoReturn=false;note('Retour automatique annulé depuis le conducteur.');}
    },
    transportChanged(deck) {
      if(deck.state==='Error' && deck.generation!==failedDeckGeneration && exposed()){
        failedDeckGeneration=deck.generation;decoderLost();
      }
      native?.transportChanged?.(deck);warmSounds(deck);
    },checkPlayout,
    hasActiveRoute() {return !!(native?.displayId() || native?.cleanSummary?.().running || native?.cleanSummary?.().starting || active);},
    graphicsCleared() { controlEpoch++;if (active || owned) abort('Automatisation désarmée par le retrait des graphismes.'); },
    assertHardwareStart() { requireThat(!configuring,'Attendre la fin de la configuration de la régie.');native?.availableForKey?.();requireThat(!simulated && !active,'Terminer la simulation ou la transition avant de démarrer la sortie physique.'); },
    attach(adapter) { native=adapter; native.send({type:'route',mode}); },
    async handle(req,res,url) {
      let status=200, value;
      try {
        if (url.pathname !== '/api/v2/production') { status=404; throw Error('Route de régie inconnue.'); }
        if (req.method === 'GET') value=snap();
        else if (req.method === 'POST') {
          const chunks=[]; let bytes=0;
          for await (const chunk of req) { bytes+=chunk.length; requireThat(bytes<=16384,'Commande trop volumineuse.'); chunks.push(chunk); }
          value=await command(JSON.parse(Buffer.concat(chunks).toString()));
        } else { status=405; throw Error('Méthode inconnue.'); }
      } catch (e) { if(status===200)status=409;value={error:e.message}; }
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify(value));
      return true;
    },
    close() { closed=true; clearInterval(clock); abort('Arrêt'); ++observerGeneration; return native?.close(); }
  };
}
module.exports={createProduction,createClipLayers};
