'use strict';

const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createStandby, confirmsFrame } = require('./playout-standby.cjs');
const { importPlayout } = require('./playout-archive.cjs');
const { PlayoutLibrary, trimSettings, label, filing, fault } = require('./playout-library.cjs');

const ACTIVE = new Set(['Starting', 'Playing', 'Pausing']);
const WAITING = new Set(['Preparing', 'Starting', 'Pausing']);
const COMMANDS = ['playout.cue', 'playout.take', 'playout.pause', 'playout.stop', 'playout.seek', 'playout.step',
  'playout.cueNext', 'playout.cancelNext', 'playout.promoteNext', 'playout.takeNext',
  'playout.restart', 'playout.next', 'playout.previous', 'playout.configure', 'audio.set', 'audio.resetPeaks', 'audio.pfl', 'audio.discover',
  'asset.organize', 'asset.remove', 'playlist.set', 'playlist.create', 'playlist.duplicate', 'playlist.group',
  'playlist.select', 'playlist.rename', 'playlist.delete', 'playlist.mode'];

function initial() {
  return { state: 'Idle', assetId: null, instanceId: null, positionMs: 0, durationMs: null,
    inMs: 0, outMs: null, hold: true, loop: false, firstFrameReady: false, framePtsMs: null, error: null };
}

function requireCondition(condition, message, status = 409) {
  if (!condition) throw fault(status, message);
}

function createPlayout({ dataDir, changed, record, ackTimeoutMs = 15000 }) {
  const library = new PlayoutLibrary(dataDir);
  const receipts = new Map();
  const sessionId = randomUUID();
  let player = initial(), generation = 0, revision = 0, decoder = null;
  const noPfl = { id:null, deviceId:'', state:'Off', peak:0, error:null };
  const zeroLevels = { peak:0, rms:0, leftPeak:0, rightPeak:0 };
  const clearPeaks = {leftHold:0,rightHold:0,overload:false};
  const profileFile = path.join(dataDir,'audio-routes-v2.json');
  const routeProfiles = new Map();
  let saveRoutes = Promise.resolve(), profileWarning = '';
  try {
    const saved=JSON.parse(fs.readFileSync(profileFile,'utf8'));
    if (!Array.isArray(saved) || saved.length > 128) throw Error();
    for (const p of saved) {
      if (typeof p.deviceId !== 'string' || !Number.isFinite(p.gain) || p.gain < 0 || p.gain > 2 ||
          !Number.isInteger(p.delayMs) || p.delayMs < 0 || p.delayMs > 500) throw Error();
      const channelPair=p.channelPair ?? 1;
      if(!Number.isInteger(channelPair) || channelPair<1 || channelPair>16)throw Error();
      routeProfiles.set(p.deviceId,{deviceId:p.deviceId,gain:p.gain,delayMs:p.delayMs,channelPair});
    }
  } catch(e) { if(e.code !== 'ENOENT') {routeProfiles.clear();profileWarning='Profils audio illisibles. Régler la route explicitement.';} }
  let embeddedAvailable = false, deviceScan = null;
  let audio = { deviceId:'', muted:true, gain:1, delayMs:0, channelPair:1, channels:0, routeRevision:0, routeError:'', devices:[], discovery:'idle', discoveryError:'', pfl:{...noPfl}, ...zeroLevels,...clearPeaks };
  function resetPfl() { audio = {...audio, pfl:{...noPfl}}; }
  function setEmbeddedAvailable(available) {
    available = available === true;
    if (embeddedAvailable === available) return;
    embeddedAvailable = available;
    updateDevices(audio.devices.filter(d=>d.deviceId !== 'graphx:embedded'));
  }
  function updateDevices(list) {
    const devices = list.filter(d=>d.deviceId !== 'graphx:embedded');
    if (embeddedAvailable && decoder) devices.push({deviceId:'graphx:embedded',label:'Sortie SDI réservée • PCM 48 kHz'});
    const has = (id) => !id || devices.some(d=>d.deviceId === id);
    const lostPgm = !has(audio.deviceId), lostPfl = !has(audio.pfl.deviceId);
    if (lostPfl) resetPfl();
    audio = {...audio,devices,...(lostPgm ? {deviceId:'',muted:true,channelPair:1,channels:0,routeRevision:audio.routeRevision+1,routeError:'Sortie audio déconnectée.',...zeroLevels,...clearPeaks} : {})};
    if (lostPfl && decoder) send('pfl');
    if (lostPgm && decoder) send('audio');
    publish();
  }
  let cursor = -1, timer, playlistRun = null, autoplayGeneration = null, closed = false, uploads = 0, restoring = false;

  let verification = null, activeStamp = null;

  let nextTakeGeneration = null, protectedEnd = false;
  const standby = createStandby({ library, sessionId, changed:publish, timeoutMs:ackTimeoutMs,
    send(command) { decoder?.send(command); } });

  function policyGate(type) {
    try { transportPolicy?.({type}); return null; }
    catch (e) { return e.message; }
  }
  function nextGate(type) {
    if (standby.snapshot()?.state !== 'Cued') return 'Attendre la première image suivante.';
    if (!(player.state === 'Idle' || player.state === 'Ended' && !player.hold))
      return 'Rendre le direct puis libérer le lecteur.';
    return policyGate(type);
  }
  function snapshot() {
    return { sessionId, generation, revision, ...player, protectedEnd, takeGate:player.fromNext?policyGate('playout.takeNext'):null, nextCue:standby.snapshot(), nextGates:{ promote:nextGate('playout.promoteNext'), take:nextGate('playout.takeNext') }, audio:{...audio,routeProfiles:[...routeProfiles.values()],profileWarning}, decoderConnected: !!decoder,
      assets: library.data.assets, playlists: library.data.playlists, playlist: library.selected.ids,
      selectedPlaylistId: library.selected.id, playlistCursor: cursor, libraryNotice: library.notice || null };
  }
  function publish() { revision++; if (!closed) changed(); }
  function journal(type, details) { record({ kind: 'playout', action: type, generation, ...details }); }
  function silenceMeters() { audio = { ...audio, ...zeroLevels }; resetPfl(); }
  function message(type) {
    return { type, sessionId, generation, assetId: player.assetId, url: library.find(player.assetId)?.url || null,
      inMs: player.inMs, outMs: player.outMs, fadeInMs:player.fadeInMs ?? 0, fadeOutMs:player.fadeOutMs ?? 0, positionMs: player.positionMs, hold: player.hold,
      audio: { deviceId:audio.deviceId, muted:audio.muted, gain:audio.gain, clipGain:player.clipGain ?? 1, delayMs:audio.delayMs, channelPair:audio.channelPair, routeRevision:audio.routeRevision },
      ...(type === 'pfl' ? {pfl:audio.pfl} : {}) };
  }
  function stopDecoder(preserveProgram = false) { try { decoder?.send({ ...message('stop'), preserveProgram }); } catch {} }
  function fail(reason) {
    const preserveProgram = protectedEnd || ['Preparing','Cued','Paused'].includes(player.state);
    verification?.abort(); activeStamp = null;
    clearTimeout(timer);
    generation++;
    player = { ...player, state: 'Error', firstFrameReady: false, error: String(reason).slice(0, 300) };
    autoplayGeneration = null;
    silenceMeters();
    stopDecoder(preserveProgram);
    journal('error', { message: player.error });
    publish();
  }
  function send(type) {
    try { decoder.send(message(type)); }
    catch (error) { fail(error.message || 'Décodeur interrompu.'); throw fault(503, player.error); }
  }
  function watch() {
    clearTimeout(timer);
    if (!WAITING.has(player.state)) return;
    const expected = generation;
    timer = setTimeout(() => {
      if (expected === generation && WAITING.has(player.state)) fail('Le décodeur ne confirme pas la commande.');
    }, ackTimeoutMs);
    timer.unref();
  }
  function startPrepare(assetId, options = {}, target, auto = false, index) {
    requireCondition(!restoring, 'Restauration vidéo en cours.');
    requireCondition(decoder, 'Démarrer le moteur de lecture vidéo de GraphX.', 503);
    const asset = library.find(assetId);
    requireCondition(asset, 'Vidéo absente de la bibliothèque.', 404);
    const trim = trimSettings(options, asset);
    const positionMs = target ?? trim.inMs;
    requireCondition(Number.isSafeInteger(positionMs) && positionMs >= trim.inMs &&
      (trim.outMs === null || positionMs < trim.outMs), 'Position hors des points IN/OUT.', 422);
    const stamp = library.stamp(asset);
    if (audio.pfl.id) { resetPfl(); send('pfl'); }
    verification?.abort();
    activeStamp = null;
    clearTimeout(timer);
    generation++;
    player = { ...initial(), ...trim, state: 'Preparing', assetId, instanceId: randomUUID(), positionMs };
    cursor = index ?? library.selected.ids.indexOf(assetId);
    autoplayGeneration = auto ? generation : null;
    silenceMeters();
    const epoch = generation;
    function prepareDecoder() {
      if (closed || epoch !== generation) return;
      activeStamp = stamp;
      watch();
      send('prepare');
    }
    if (library.verified.get(assetId) === stamp) prepareDecoder();
    else {
      verification = new AbortController();
      library.verify(asset, stamp, verification.signal).then(prepareDecoder).catch(error => {
        if (!closed && epoch === generation) fail(error.message);
      });
    }
    publish();
  }
  function fileStillVerified() {
    try { return activeStamp !== null && activeStamp === library.stamp(library.find(player.assetId)); }
    catch { return false; }
  }
  function take() {
    requireCondition(decoder && ['Cued', 'Paused'].includes(player.state) && player.firstFrameReady,
      'GO refusé : attendre la première image confirmée par le décodeur.');
    if (!fileStillVerified()) {
      fail('Le fichier vidéo a changé depuis le CUE. Réimporte le média et prépare-le de nouveau.');
      throw fault(409,player.error);
    }
    playlistRun = library.selected.mode === 'next' ? library.selected.id : null;
    resetPfl();
    player = { ...player, state: 'Starting' };
    watch();
    send('play');
    publish();
  }
  function stop() {
    verification?.abort(); activeStamp = null;
    generation++;
    clearTimeout(timer);
    autoplayGeneration = null;
    player = initial();
    silenceMeters();
    stopDecoder();
    publish();
  }
  function changeAudio(command) {
    const selected = command.deviceId ?? audio.deviceId;
    const defaults = selected !== audio.deviceId ? (routeProfiles.get(selected) || {gain:1,delayMs:0,channelPair:1}) : audio;
    const { deviceId, muted, gain, delayMs, channelPair } = { ...audio, muted:selected === audio.deviceId ? audio.muted : true, gain:defaults.gain, delayMs:defaults.delayMs,channelPair:defaults.channelPair, ...command };
    requireCondition(typeof deviceId === 'string' && typeof muted === 'boolean' &&
      Number.isFinite(gain) && gain >= 0 && gain <= 2 && Number.isInteger(delayMs) && delayMs >= 0 && delayMs <= 500, 'Réglages audio invalides.', 422);
    requireCondition(!deviceId || audio.devices.some(d => d.deviceId === deviceId), 'Sortie audio indisponible.', 422);
    const fixedPair=!deviceId || deviceId==='graphx:meter' || deviceId==='graphx:embedded';
    const channels=fixedPair ? 2 : deviceId===audio.deviceId ? audio.channels : 0;
    requireCondition(Number.isInteger(channelPair) && channelPair>=1 && channelPair<=16 && (!channels || channelPair*2<=channels), 'Paire stéréo indisponible sur cette sortie.',422);
    requireCondition(channels || channelPair===1 || channelPair===routeProfiles.get(deviceId)?.channelPair,'Appliquer d’abord la sortie pour identifier ses canaux.',422);
    requireCondition(muted || deviceId, 'Choisis une sortie avant d’ouvrir le son.', 422);
    requireCondition(!deviceId || deviceId !== audio.pfl.deviceId, 'Arrête la préécoute avant de choisir cette sortie comme programme.');
    const routeChanged=deviceId!==audio.deviceId || channelPair!==audio.channelPair || !!audio.routeError;
    audio = { ...audio, deviceId, muted, gain, delayMs, channelPair,channels,routeError:'',routeRevision:audio.routeRevision+Number(routeChanged), ...(muted ? zeroLevels : {}), ...(routeChanged ? clearPeaks : {}) };
    if (decoder) send('audio');
    if (deviceId && (!routeProfiles.has(deviceId) || routeProfiles.get(deviceId).gain !== gain || routeProfiles.get(deviceId).delayMs !== delayMs || routeProfiles.get(deviceId).channelPair !== channelPair)) {
      if (routeProfiles.size >= 128 && !routeProfiles.has(deviceId)) routeProfiles.delete(routeProfiles.keys().next().value);
      routeProfiles.set(deviceId,{deviceId,gain,delayMs,channelPair});
      const data=JSON.stringify([...routeProfiles.values()]);
      saveRoutes=saveRoutes.then(async()=>{
        await fs.promises.writeFile(profileFile+'.tmp',data,{mode:0o600});
        await fs.promises.rename(profileFile+'.tmp',profileFile);
        profileWarning='';
      }).catch(()=>{profileWarning='Sauvegarde des réglages audio impossible.';}).finally(publish);
    }
    publish();
  }
  function changePfl(command) {
    requireCondition(typeof command.enabled === 'boolean','Choix de préécoute invalide.',422);
    if (command.enabled) {
      requireCondition(player.state === 'Cued' && player.firstFrameReady && decoder,'Cuer un clip avant la préécoute.');
      const deviceId = command.deviceId;
      requireCondition(deviceId && deviceId !== audio.deviceId && deviceId !== 'graphx:embedded' &&
        audio.devices.some(d=>d.deviceId === deviceId),'Choisir un casque distinct de la sortie programme.',422);
      audio = {...audio,pfl:{id:randomUUID(),deviceId,state:'Preparing',peak:0,error:null}};
    } else resetPfl();
    if (decoder) send('pfl');
    publish();
  }
  function sameList(left, right) { return Array.isArray(left) && left.length === right.length && left.every((v,i) => v === right[i]); }
  let checkMediaRemoval = () => {};
  async function removeAsset(command) {
    const {assetId,expectedOccurrences}=command;
    requireCondition(Number.isSafeInteger(expectedOccurrences) && expectedOccurrences>=0,'Confirmer le nombre d’occurrences de ce média.',422);
    requireCondition(library.find(assetId),'Média introuvable ou retrait en cours.',404);
    function check() {
      requireCondition(assetId!==player.assetId,'Arrête et libère ce clip dans le lecteur avant de le retirer.');
      requireCondition(assetId!==standby.snapshot()?.assetId,'Annule le CUE de ce clip suivant avant de le retirer.');
      checkMediaRemoval(assetId);
    }
    check();
    library.removing.add(assetId);
    let activeListAffected;
    const beforeGeneration=generation;
    try {
      await library.update(draft => {
        check();
        const rules=draft.stingerRules;
        const pairs=[rules?.project,...Object.values(rules?.playlists || {}),
          ...Object.entries(rules?.clips || {}).filter(([id])=>id!==assetId).map(([,pair])=>pair)];
        requireCondition(!pairs.some(pair=>pair?.in?.assetId===assetId || pair?.out?.assetId===assetId),
          'Ce média sert de stinger. Remplace-le ou désactive sa transition dans Régie & sorties.');
        const occurrences=draft.playlists.reduce((sum,list)=>sum+list.ids.filter(id=>id===assetId).length,0);
        requireCondition(occurrences===expectedOccurrences,'Les playlists ont changé. Vérifie le retrait et confirme à nouveau.');
        const selected=draft.playlists.find(list=>list.id===draft.selectedPlaylistId);
        if(selected.ids.includes(assetId))activeListAffected=selected.id;
        if(rules)delete rules.clips[assetId];
        draft.assets=draft.assets.filter(asset=>asset.id!==assetId);
        for(const list of draft.playlists)list.ids=list.ids.filter(id=>id!==assetId);
      },{beforeCommit:check});
      if(activeListAffected===library.selected.id && generation===beforeGeneration){
        if(library.selected.ids[cursor]!==player.assetId)cursor=library.selected.ids.indexOf(player.assetId);
        autoplayGeneration=null;playlistRun=null;
      }
    } finally { library.removing.delete(assetId); }
    publish();
  }
  async function editLibrary(command) {
    const expectedGeneration = generation;
    const selectedBefore = library.selected.id;
    await library.update(draft => {
      const current = draft.playlists.find(p => p.id === draft.selectedPlaylistId);
      const target = command.playlistId || current.id;
      const list = draft.playlists.find(p => p.id === target);
      requireCondition(list || command.type === 'playlist.create', 'Playlist introuvable.', 404);
      switch (command.type) {
        case 'playlist.set':
          requireCondition(sameList(command.expectedIds, list.ids), 'La playlist a changé. Recharge son ordre.');
          requireCondition(Array.isArray(command.ids) && command.ids.length <= 1000 &&
            command.ids.every(id => draft.assets.some(asset=>asset.id===id) && !library.removing.has(id)), 'La playlist contient un média inconnu ou dépasse 1 000 entrées.', 422);
          list.ids = [...command.ids];
          break;
        case 'playlist.mode':
          requireCondition(['manual','next'].includes(command.mode), 'Enchaînement de playlist invalide.', 422);
          list.mode = command.mode;
          break;
        case 'playlist.create':
        case 'playlist.duplicate': {
          requireCondition(draft.playlists.length < 100, 'Maximum 100 playlists.');
          const copy = command.type === 'playlist.duplicate';
          const id = randomUUID();
          const next = copy ? structuredClone(list) : {ids:[],mode:'manual'};
          draft.playlists.push({...next,id,name:label(command.name)});
          if (copy && draft.stingerRules?.playlists[list.id])
            draft.stingerRules.playlists[id] = structuredClone(draft.stingerRules.playlists[list.id]);
          break;
        }
        case 'playlist.group':
          if (command.group === '') delete list.group;
          else list.group = label(command.group);
          break;
        case 'playlist.rename': list.name = label(command.name); break;
        case 'playlist.delete':
          requireCondition(draft.playlists.length>1, 'Crée une autre playlist avant de supprimer la dernière.');
          draft.playlists = draft.playlists.filter(p => p !== list);
          if(list.id===current.id)draft.selectedPlaylistId=draft.playlists[0].id;
          if (draft.stingerRules) delete draft.stingerRules.playlists[list.id];
          break;
        case 'playlist.select': draft.selectedPlaylistId = list.id; break;
      }
    });
    if (expectedGeneration === generation && (command.type === 'playlist.set' || selectedBefore !== library.selected.id)) {
      if (library.selected.ids[cursor] !== player.assetId) cursor = library.selected.ids.indexOf(player.assetId);
      // A playlist edit during a show never arms an unattended next TAKE.
      autoplayGeneration = null;
      playlistRun = null;
    }
    publish();
  }

  async function execute(command) {
    const { type, assetId } = command;
    requireCondition(!restoring || type === 'playout.stop', 'Restauration vidéo en cours.');
    if (type.startsWith('playlist.')) return editLibrary(command);
    if (type === 'asset.remove') return removeAsset(command);
    if (type === 'asset.organize') {
      requireCondition(typeof command.folder === 'string' && typeof command.category === 'string','Précise le dossier et la catégorie.',422);
      const fields=filing(command);
      await library.update(draft=>{
        const asset=draft.assets.find(a=>a.id===assetId);
        requireCondition(asset,'Média inconnu.',404);
        delete asset.folder; delete asset.category;
        Object.assign(asset,fields);
      });
      publish(); return;
    }
    if (type === 'audio.set') return changeAudio(command);
    if (type === 'audio.resetPeaks') { audio={...audio,...clearPeaks};publish();return; }
    if (type === 'audio.pfl') return changePfl(command);
    if (type === 'audio.discover') {
      requireCondition(command.allowMicrophone === true && decoder && !deviceScan && !ACTIVE.has(player.state),'Autorisation explicite requise ou recherche en cours.');
      deviceScan = randomUUID();
      audio = {...audio,discovery:'pending',discoveryError:''};
      decoder.send({...message('discover'),scanId:deviceScan});
      publish();return;
    }
    if (type === 'playout.cueNext') {
      requireCondition(decoder, 'Démarrer le moteur de lecture vidéo de GraphX.', 503);
      return standby.prepare(command);
    }
    if (type === 'playout.cancelNext') return standby.cancel(command.nextId);
    if (type === 'playout.promoteNext' || type === 'playout.takeNext') {
      requireCondition(decoder && (player.state === 'Idle' || player.state === 'Ended' && !player.hold),
        'Rendre le direct puis libérer le lecteur avant de charger le suivant.');
      const saved = standby.claim(command.nextId);
      const trim = trimSettings(saved);
      verification?.abort();
      clearTimeout(timer);
      generation++;
      activeStamp = saved.stamp;
      player = { ...initial(), ...trim, state:'Preparing', fromNext:true, instanceId:randomUUID(), assetId:saved.assetId, positionMs:saved.positionMs };
      cursor = library.selected.ids.indexOf(saved.assetId);
      nextTakeGeneration = type === 'playout.takeNext' ? generation : null;
      autoplayGeneration = null;
      silenceMeters();
      watch();
      try { decoder.send({ ...message('adopt'), nextId:saved.id }); }
      catch (e) { fail(e.message); }
      publish();
      return;
    }
    if (type === 'playout.stop') return stop();
    if (type === 'playout.take') return take();
    if (type === 'playout.pause') {
      requireCondition(player.state === 'Playing', 'Aucune lecture à mettre en pause.');
      player = { ...player, state: 'Pausing' };
      watch();
      send('pause');
      publish();
      return;
    }
    if (type === 'playout.configure') {
      const asset = library.find(assetId);
      requireCondition(asset, 'Média introuvable.', 404);
      const trim = trimSettings(command, asset);
      requireCondition(assetId !== player.assetId || !ACTIVE.has(player.state), 'Arrête ou mets en pause la lecture avant de modifier les points.');
      const current = generation;
      await library.update(data => Object.assign(data.assets.find(a => a.id === assetId), trim));
      if (current === generation && player.assetId === assetId && !ACTIVE.has(player.state)) startPrepare(assetId, trim);
      else publish();
      return;
    }
    requireCondition(!ACTIVE.has(player.state), 'Mets la vidéo en pause ou arrête-la avant de préparer une autre image.');
    switch (type) {
      case 'playout.cue': return startPrepare(assetId, command);
      case 'playout.restart': return startPrepare(player.assetId, player, player.inMs, false, cursor);
      case 'playout.step': {
        requireCondition(command.direction===1 || command.direction===-1,'Sens du pas invalide.',422);
        requireCondition(player.state==='Cued' && player.firstFrameReady,'Cuer une image avant le pas à pas.');
        const forward=command.direction===1;
        requireCondition(!forward || Number.isFinite(player.frameEndMs),'Fin de trame inconnue.');
        const target=Math.max(player.inMs,forward?Math.ceil(player.frameEndMs):Math.ceil(player.framePtsMs)-1);
        requireCondition((forward || player.framePtsMs>player.inMs) && target<(player.outMs??player.durationMs),'Limite du clip atteinte.');
        return startPrepare(player.assetId,player,target,false,cursor);
      }
      case 'playout.seek':
        requireCondition(Number.isSafeInteger(command.positionMs), 'Position requise en millisecondes.', 422);
        return startPrepare(player.assetId, player, command.positionMs, false, cursor);
      case 'playout.next':
      case 'playout.previous': {
        const index = cursor + (type === 'playout.next' ? 1 : -1);
        requireCondition(index >= 0 && index < library.selected.ids.length, 'Limite de la playlist atteinte.');
        return startPrepare(library.selected.ids[index], {}, undefined, false, index);
      }
    }
  }

  let transportPolicy=null;
  function command(input, internal=false) {
    requireCondition(!closed, 'Le moteur vidéo est arrêté.', 503);
    requireCondition(input && typeof input === 'object' && COMMANDS.includes(input.type), 'Commande vidéo inconnue.', 400);
    requireCondition(input.sessionId === sessionId, 'La session du moteur a changé.');
    requireCondition(typeof input.requestId === 'string' && /^[\w-]{1,80}$/.test(input.requestId), 'Identifiant de commande requis.', 400);
    const key = input.requestId;
    const digest = createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(input).sort(([a],[b]) => a.localeCompare(b))))).digest('hex');
    const prior = receipts.get(key);
    if (prior) {
      requireCondition(prior.digest === digest, 'Identifiant déjà utilisé pour une autre commande.');
      return prior.promise;
    }
    const receipt = { digest };
    receipts.set(key, receipt);
    if (receipts.size > 500) receipts.delete(receipts.keys().next().value);
    receipt.promise = (async () => {
      try {
        requireCondition(input.generation === generation, 'La génération de lecture a changé.');
        if (!internal) {
          transportPolicy?.(input);
          if (input.type === 'playout.take' && player.fromNext) transportPolicy?.({type:'playout.takeNext'});
        }
        await execute(input);
        journal(input.type, { requestId: key, result: 'accepted' });
        receipt.status = 'completed';
        return { ok: true, playout: snapshot() };
      } catch (error) {
        receipt.status = 'rejected';
        receipt.error = error.message;
        journal(input.type, { requestId: key, result: 'rejected', message: error.message });
        throw error;
      }
    })();
    return receipt.promise;
  }

  function report(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.nextId) return standby.report(msg);
    if (msg.type === 'discovery') {
      if (!deviceScan || deviceScan !== msg.scanId) return false;
      deviceScan = null;
      audio = {...audio,discovery:msg.error?'error':'done',discoveryError:String(msg.error || '').slice(0,200)};
      publish(); return true;
    }
    if(msg.type==='audioRoute') {
      if(msg.deviceId!==audio.deviceId || msg.channelPair!==audio.channelPair || msg.routeRevision!==audio.routeRevision || !Number.isInteger(msg.channels) || msg.channels<0 || msg.channels>32)return false;
      audio={...audio,channels:msg.channels,routeError:String(msg.error || '').slice(0,200),...(msg.error ? {muted:true,...zeroLevels} : {})};
      publish();return true;
    }
    if (msg.type === 'devices') {
      if (!Array.isArray(msg.devices)) return false;
      const devices = msg.devices.slice(0, 64).filter(d => typeof d?.deviceId === 'string' && d.deviceId.length <= 512 &&
        typeof d.label === 'string').map(d => ({ deviceId: d.deviceId, label: d.label.slice(0, 200) }));
      updateDevices(devices); return true;
    }
    if (msg.sessionId !== sessionId || msg.generation !== generation || player.state === 'Idle' || player.state === 'Error') return false;
    if (msg.type === 'pfl') {
      if (player.state !== 'Cued' || !audio.pfl.id || msg.id !== audio.pfl.id) return false;
      if (msg.state === 'Listening' && Number.isFinite(msg.peak)) {
        audio = {...audio,pfl:{...audio.pfl,state:'Listening',peak:Math.max(0,msg.peak)}};
      } else if (msg.state === 'Off' || msg.state === 'Error') {
        resetPfl(); audio = {...audio,pfl:{...audio.pfl,state:msg.state,error:String(msg.error || '').slice(0,200)}};
      } else return false;
      publish(); return true;
    }
    if (msg.type === 'meters') {
      if (player.state !== 'Playing' || audio.muted || !Number.isFinite(msg.peak) || !Number.isFinite(msg.rms)) return false;
      const leftPeak=Number.isFinite(msg.leftPeak)?Math.max(0,msg.leftPeak):0, rightPeak=Number.isFinite(msg.rightPeak)?Math.max(0,msg.rightPeak):0;
      audio = { ...audio, peak: Math.max(0, msg.peak), rms:Math.max(0,msg.rms), leftPeak, rightPeak, leftHold:Math.max(audio.leftHold,leftPeak), rightHold:Math.max(audio.rightHold,rightPeak), overload:audio.overload || msg.peak>=1 };
      publish(); return true;
    }
    if (msg.type === 'error') { fail(msg.message || 'Échec du décodeur.'); return true; }
    const position = msg.positionMs;
    if (!Number.isFinite(position) || position < 0) return false;
    switch (msg.type) {
      case 'ready': {
        if (player.state !== 'Preparing') return false;
        const valid = fileStillVerified() && confirmsFrame(player, msg);
        if (!valid) { fail('Le décodeur ne confirme pas une image au point demandé. Vérifie IN/OUT et le média.'); return false; }
        clearTimeout(timer);
        player = { ...player, state: 'Cued', firstFrameReady: true, framePtsMs: msg.framePtsMs, frameEndMs: msg.frameEndMs??null, durationMs: msg.durationMs };
        if (nextTakeGeneration === generation) {
          nextTakeGeneration = null;
          try { transportPolicy?.({type:'playout.takeNext'}); take(); }
          catch (e) { player = {...player, notice:e.message}; journal('playout.takeNext',{result:'held',message:e.message}); }
        }
        if (!protectedEnd && autoplayGeneration === generation) { autoplayGeneration = null; take(); }
        break;
      }
      case 'playing':
        if (player.state !== 'Starting') return false;
        clearTimeout(timer);
        player = { ...player, state: 'Playing', positionMs: position };
        delete player.fromNext;
        break;
      case 'paused':
        if (player.state !== 'Pausing') return false;
        clearTimeout(timer);
        player = { ...player, state: 'Paused', positionMs: position };
        silenceMeters();
        break;
      case 'position':
        if (player.state !== 'Playing' || position < player.positionMs) return false;
        player = { ...player, positionMs: Math.min(position, player.outMs ?? player.durationMs) };
        break;
      case 'ended':
        if (!['Playing','Pausing','Starting'].includes(player.state)) return false;
        clearTimeout(timer);
        player = { ...player, state: 'Ended', positionMs: Math.min(position, player.outMs ?? player.durationMs), firstFrameReady: false };
        silenceMeters();
        if (protectedEnd) break;
        try {
          if (player.loop) { startPrepare(player.assetId, player, player.inMs, true, cursor); return true; }
          if (playlistRun === library.selected.id && library.selected.mode === 'next' && cursor >= 0 && cursor + 1 < library.selected.ids.length) {
            startPrepare(library.selected.ids[cursor + 1], {}, undefined, true, cursor + 1); return true;
          }
        } catch (error) { fail(error.message); return false; }
        if (!player.hold) stopDecoder();
        break;
      default: return false;
    }
    publish();
    return true;
  }

  function attachDecoder(sendMessage) {
    requireCondition(typeof sendMessage === 'function' && !closed, 'Décodeur invalide.');
    if (decoder) decoder.handle.disconnect();
    const link = { send: sendMessage };
    link.handle = {
      report: msg => decoder === link && !closed && report(msg),
      disconnect() {
        if (decoder !== link) return;
        decoder = null; deviceScan=null; standby.reset(false);
        audio = { ...audio, deviceId:'', muted:true, channelPair:1, channels:0, routeRevision:audio.routeRevision+1, routeError:'', devices:[], discovery:'idle', discoveryError:'', pfl:{...noPfl}, ...zeroLevels,...clearPeaks };
        if (!['Idle','Error'].includes(player.state)) fail('Décodeur vidéo déconnecté. Prépare de nouveau le média.');
        else publish();
      }
    };
    decoder = link;
    publish();
    return link.handle;
  }

  return {
    snapshot, command, cancelStandby(){standby.reset();publish();}, setTransportPolicy(check){transportPolicy=check;},
    setMediaRemovalPolicy(check){checkMediaRemoval=check;}, attachDecoder, setEmbeddedAvailable, library, commands: COMMANDS,
    protectEnd(value) {
      if (protectedEnd === value) return;
      protectedEnd = value;
      if (value) autoplayGeneration = null;
      publish();
    },
    async import(stream, mime, name, size, replaceId = null) {
      requireCondition(!restoring, 'Restauration vidéo en cours.');
      requireCondition(!closed && uploads < 2, 'Import vidéo déjà en cours.', 429);
      uploads++;
      try { const asset = await library.import(stream, mime, name, size, replaceId); publish(); return asset; }
      finally { uploads--; }
    },
    async restore(stream) {
      transportPolicy?.({type:'library.restore'});
      requireCondition(!closed && !restoring && uploads === 0 && ['Idle','Error'].includes(player.state), 'Arrête le playout et termine les imports avant de restaurer la bibliothèque.');
      restoring = true; standby.reset();
      const epoch = generation;
      const assertCurrent = () => {
        transportPolicy?.({type:'library.restore'});
        requireCondition(!closed && generation === epoch, 'Restauration interrompue.');
      };
      try {
        await library.queue;
        await importPlayout(stream,library,assertCurrent);
        cursor = -1;
        if (!protectedEnd) stop();
        journal('library.restore',{ result:'accepted' });
      } finally { restoring = false; }
    },
    receipt(id) {
      const found = receipts.get(id);
      return found ? { requestId: id, state: found.status || 'running', error: found.error || null } : null;
    },
    async close() {
      closed = true; standby.reset(); stop(); decoder = null;
      await Promise.all([library.queue,saveRoutes]);
    }
  };
}

module.exports = { createPlayout };
