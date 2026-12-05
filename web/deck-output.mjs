import { StingerPCM } from './stinger-pcm.mjs';
import { DeckAudio, CueMonitor } from './deck-audio.mjs';
import { publishDeckCanvas } from './deck-mirror.mjs';

const bridge = window.graphxDeck;
const stage = document.querySelector('#decode');
const program = document.querySelector('#program');
const output = program.getContext('2d');
const audio = new DeckAudio(packet => bridge.embeddedPCM(packet), route => bridge.report({type:'audioRoute',...route}));
const pfl = new CueMonitor();
let deck = null, nextDeck = null, programVisible = false;

function clearProgram() {
  output.clearRect(0, 0, program.width, program.height);
  programVisible = false;
  publishDeckCanvas(program, programVisible);
}

function show(source, width, height) {
  const scale = Math.min(program.width / width, program.height / height);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  output.fillStyle = '#000';
  output.fillRect(0, 0, program.width, program.height);
  output.drawImage(source, Math.floor((program.width - w) / 2), Math.floor((program.height - h) / 2), w, h);
  programVisible = true;
  publishDeckCanvas(program, programVisible);
}

function emit(d, type, fields = {}) {
  if (d === nextDeck) bridge.report({ type, sessionId:d.command.sessionId, nextId:d.command.nextId, ...fields });
  else if (d === deck) bridge.report({ type, sessionId:d.command.sessionId, generation:d.command.generation, ...fields });
}

function dispose(d) {
  if (!d) return;
  d.abort.abort();
  clearTimeout(d.outTimer);
  d.video.pause();
  d.video.removeAttribute('src');
  d.video.load();
  d.video.remove();
  d.stageBackup?.close();
  d.held?.close();
}

function release(preserveProgram = false) {
  const d = deck;
  deck = null;
  pfl.stop();
  audio.detach();
  dispose(d);
  if (!preserveProgram) clearProgram();
}

function releaseNext() {
  const old = nextDeck;
  nextDeck = null;
  dispose(old);
}

function fail(d, error) {
  if (nextDeck === d) {
    emit(d, 'error', { message:error.message || 'Décodage du clip suivant interrompu.' });
    releaseNext();
    return;
  }
  if (deck !== d) return;
  emit(d, 'error', { message: error.message || 'Décodeur interrompu.' });
  // Only an authoritative stop may remove Program. The tally can change while decoding.
  release(true);
}

function capture(d, metadata) {
  // rVFC identifies the sample by PTS. Keep a decoder-backed copy that survives seek and pause.
  const frame = new VideoFrame(d.video);
  if (!frame.displayWidth || !frame.displayHeight || frame.displayWidth > 4096 || frame.displayHeight > 4096) {
    frame.close();
    throw Error('Dimensions vidéo incompatibles (4096 pixels maximum par axe).');
  }
  const pts = metadata.mediaTime * 1000;
  if (!Number.isFinite(pts) || Math.abs(frame.timestamp / 1000 - pts) > 2) {
    frame.close();
    return null; // A seek may deliver its old compositor event before the replacement sample.
  }
  return { frame, pts, duration: frame.duration ? frame.duration / 1000 : 0 };
}

async function prepare(d) {
  const { video, command, abort } = d;
  const target = command.positionMs;
  const signal = abort.signal;
  if (!Number.isFinite(target) || target < 0) throw Error('Position de préparation invalide.');
  const sourceURL = new URL(command.url, location.href);
  if (sourceURL.origin !== location.origin) throw Error('Source vidéo extérieure au moteur.');

  // Observe the first presentation before assigning src. loadeddata alone is insufficient on a cold WebM.
  const held = await new Promise((resolve, reject) => {
    let metadataLoaded = false, callbackId = 0, settled = false, candidate, pending;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      video.cancelVideoFrameCallback(callbackId);
      signal.removeEventListener('abort', cancel);
      video.removeEventListener('error', invalid);
      video.removeEventListener('loadedmetadata', loaded);
      video.removeEventListener('loadeddata', retry);
      video.removeEventListener('seeked', retry);
      clearTimeout(timeout);
      if (error) { candidate?.frame.close(); reject(error); } else resolve(value);
    };
    const cancel = () => finish(Error('Préparation annulée.'));
    const invalid = () => finish(Error(video.error?.message || 'Média illisible ou codec indisponible.'));
    const timeout = setTimeout(() => finish(Error('Première image horodatée indisponible.')), 7500);
    function loaded() {
      const duration = video.duration * 1000;
      if (!Number.isFinite(duration) || target >= duration || command.outMs != null && command.outMs > duration + 2) {
        finish(Error('Les bornes du clip dépassent sa durée.'));
        return;
      }
      if (Math.max(command.fadeInMs ?? 0, command.fadeOutMs ?? 0) > (command.outMs ?? duration) - command.inMs + 1) {
        finish(Error('La durée du fondu dépasse les points IN/OUT du clip.'));
        return;
      }
      metadataLoaded = true;
      if (target > 0) video.currentTime = target / 1000;
    }
    function onFrame(_now, metadata) {
      if (settled) return;
      callbackId = video.requestVideoFrameCallback(onFrame);
      pending = metadata;
      retry();
    }
    function retry() {
      if (settled || !pending || !metadataLoaded || video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      const metadata = pending;
      pending = null;
      try {
        const pts = metadata.mediaTime * 1000;
        if (candidate) {
          if (pts <= candidate.pts) return;
          video.pause();
          // Under load the compositor can skip presentations. A skipped PTS cannot bound our held sample.
          if (pts <= target || metadata.presentedFrames !== candidate.presentations + 1) {
            finish(Error('Impossible de confirmer la durée de la première image.'));
            return;
          }
          finish(null, { ...candidate, end: pts });
          return;
        }
        if (video.seeking || Math.abs(video.currentTime * 1000 - target) > 2 || pts > target + 1) return;
        const captured = capture(d, metadata);
        if (!captured) return;
        if (captured.duration > 0 && target >= captured.pts + captured.duration) { captured.frame.close(); return; }
        candidate = { ...captured, presentations: metadata.presentedFrames };
        const end = captured.pts + captured.duration;
        if (Math.abs(pts - target) <= 1 || captured.duration > 0 && target < end) {
          finish(null, { ...candidate, end: captured.duration > 0 ? end : null });
        } else {
          // A VFR frame may span an arbitrary IN between PTS. Read its successor in silence before ACK.
          video.playbackRate = .25;
          video.play().catch(invalid);
        }
      } catch (error) { finish(error); }
    }
    signal.addEventListener('abort', cancel, { once: true });
    video.addEventListener('error', invalid, { once: true });
    video.addEventListener('loadedmetadata', loaded, { once: true });
    video.addEventListener('loadeddata', retry);
    video.addEventListener('seeked', retry);
    callbackId = video.requestVideoFrameCallback(onFrame);
    video.src = sourceURL.href;
    video.load();
  });

  if (deck !== d && nextDeck !== d) { held.frame.close(); return; }
  video.pause();
  video.playbackRate = 1;
  d.held = held.frame;
  // Resolve GPU decoding into a private surface before acknowledging. Zero alpha and black are valid pixels.
  const scale = Math.min(1, 320 / d.held.displayWidth, 180 / d.held.displayHeight);
  const staging = new OffscreenCanvas(Math.max(1, Math.round(d.held.displayWidth * scale)), Math.max(1, Math.round(d.held.displayHeight * scale)));
  const ctx = staging.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(d.held, 0, 0, staging.width, staging.height);
  const previewBytes = new Uint8Array(await (await staging.convertToBlob({ type: 'image/png' })).arrayBuffer());
  if (deck !== d && nextDeck !== d) return;
  if (Math.abs(video.currentTime * 1000 - target) > 2) {
    await new Promise((resolve, reject) => {
      const reset = () => { cleanup(); resolve(); };
      const cancel = () => { cleanup(); reject(Error('Retour au point IN interrompu.')); };
      const cleanup = () => { clearTimeout(timeout); video.removeEventListener('seeked', reset); signal.removeEventListener('abort', cancel); };
      const timeout = setTimeout(cancel, 2000);
      video.addEventListener('seeked', reset);
      signal.addEventListener('abort', cancel);
      video.currentTime = target / 1000;
    });
  }
  if (d === deck) await audio.configure(d.settings, false);
  if (d !== deck && d !== nextDeck) return;
  d.ready = true;
  d.lastPts = held.pts;
  d.proof = { previewBytes, positionMs:target, durationMs:Math.round(video.duration * 1000),
    framePtsMs:held.pts, frameEndMs:held.end, width:video.videoWidth, height:video.videoHeight };
  emit(d, 'ready', d.proof);
}

function end(d) {
  if (deck !== d || !d.playing) return;
  d.playing = false;
  audio.playing = false;
  audio.silence();
  d.video.pause();
  clearTimeout(d.outTimer);
  emit(d, 'ended', { positionMs: Math.round(d.command.outMs ?? d.video.duration * 1000) });
}

function scheduleOut(d) {
  clearTimeout(d.outTimer);
  if (d !== deck || !d.playing || d.command.outMs == null) return;
  const remaining = d.command.outMs - d.video.currentTime * 1000;
  if (remaining <= 1) end(d);
  else d.outTimer = setTimeout(() => scheduleOut(d), remaining);
}

async function play(d) {
  if (!d.ready || !d.held || d.playing) return;
  pfl.stop();
  d.playing = true;
  if (!d.shown) {
    show(d.held, d.held.displayWidth, d.held.displayHeight);
    d.shown = true;
  }
  // Release the already verified frame first. Audio remains silenced until play succeeds.
  const epoch = ++d.epoch;
  await d.video.play();
  if (deck !== d || !d.playing || d.epoch !== epoch) return;
  await audio.configure(d.settings, true);
  if (deck !== d || !d.playing || d.epoch !== epoch) return;
  emit(d, 'playing', { positionMs: Math.round(d.lastPts) });
  scheduleOut(d);
  function paint(_now, metadata) {
    if (deck !== d || !d.playing || d.epoch !== epoch) return;
    const pts = metadata.mediaTime * 1000;
    if (d.command.outMs != null && pts >= d.command.outMs) { end(d); return; }
    d.video.requestVideoFrameCallback(paint);
    if (pts < d.lastPts || d.video.seeking) return;
    d.lastPts = pts;
    show(d.video, d.video.videoWidth, d.video.videoHeight);
    if (performance.now() - d.lastStatus >= 200) {
      d.lastStatus = performance.now();
      emit(d, 'position', { positionMs: Math.round(pts) });
      emit(d, 'meters', audio.levels());
    }
  }
  d.video.requestVideoFrameCallback(paint);
}

async function command(message) {
  if (message.type === 'discover') {
    // Output labels can be withheld until the origin has device permission. This path is operator-initiated.
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      for (const track of stream.getTracks()) track.stop();
      await inventory();
      bridge.report({type:'discovery',scanId:message.scanId});
    } catch (e) {
      bridge.report({type:'discovery',scanId:message.scanId,error:e.message});
    } finally { for (const track of stream?.getTracks() || []) track.stop(); }
    return;
  }
  if (message.type === 'stop') { release(message.preserveProgram === true); return; }
  if (message.type === 'cancelNext') {
    if (nextDeck?.command.nextId === message.nextId) releaseNext();
    return;
  }
  if (message.type === 'adopt') {
    const d = nextDeck;
    if (!d?.ready || !d.held || d.command.nextId !== message.nextId || d.command.sessionId !== message.sessionId) {
      bridge.report({type:'error',sessionId:message.sessionId,generation:message.generation,message:'Première image suivante perdue. Préparer de nouveau.'});
      return;
    }
    release(true);
    nextDeck = null;
    deck = d;
    d.command = message;
    d.settings = message.audio;
    try {
      audio.attach(d.video, {sessionId:message.sessionId,generation:message.generation},message);
      await audio.configure(d.settings, false);
      if (deck === d) emit(d, 'ready', d.proof);
    } catch (e) { fail(d, e); }
    return;
  }
  if (message.type === 'prepare' || message.type === 'prepareNext') {
    const standby = message.type === 'prepareNext';
    if (standby) releaseNext(); else release(true);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    stage.append(video);
    const d = { command: message, video, abort: new AbortController(), settings: message.audio,
      ready: false, playing: false, shown: false, epoch: 0, lastPts: 0, lastStatus: 0 };
    if (standby) nextDeck = d;
    else {
      deck = d;
      audio.attach(video, {sessionId:message.sessionId,generation:message.generation},message);
    }
    video.addEventListener('ended', () => end(d), { signal: d.abort.signal });
    video.addEventListener('error', () => fail(d, Error(video.error?.message || 'Décodage interrompu.')), { signal: d.abort.signal });
    try { await prepare(d); } catch (error) { fail(d, error); }
    return;
  }
  const d = deck;
  if (message.type==='audio' && !d) { await audio.configure(message.audio,false).catch(()=>audio.stopEffect());return; }
  if (!d || message.sessionId !== d.command.sessionId || message.generation !== d.command.generation) return;
  try {
    d.settings = message.audio;
    if (message.type === 'pfl') {
      if (message.pfl.state === 'Preparing' && d.ready && !d.playing) {
        await pfl.start(message, fields=>emit(d,'pfl',fields));
      } else pfl.stop();
    }
    if (message.type === 'audio') await audio.configure(d.settings, d.playing);
    if (message.type === 'play') await play(d);
    if (message.type === 'pause') {
      d.epoch++;
      d.playing = false;
      d.video.pause();
      audio.playing = false;
      audio.silence();
      clearTimeout(d.outTimer);
      emit(d, 'paused', { positionMs: Math.round(d.lastPts) });
    }
  } catch (error) { if (d.playing || error.name !== 'AbortError') fail(d, error); }
}

async function inventory() {
  audio.checkDeviceLayout();
  const devices = await DeckAudio.devices().catch(() => []);
  if (deck?.settings.deviceId && deck.settings.deviceId !== 'graphx:embedded' && !devices.some(d => d.deviceId === deck.settings.deviceId)) {
    fail(deck, Error('Sortie audio déconnectée.'));
  }
  bridge.report({ type: 'devices', devices });
}

if (bridge) {
  bridge.listen(command);
  bridge.online();
  clearProgram();
  inventory();
  navigator.mediaDevices?.addEventListener('devicechange', inventory);
}

// The physical split controller can stage the held first frame on its reserved clean
// connector after verifying that the mixer's current program is another source.
bridge.onStage(async message=>{
  const d=deck;
  if(!d || d.command.generation!==message.generation || d.command.sessionId!==message.sessionId)return;
  if(message.type==='cancel'){
    d.stageId=null;
    if(!d.playing && !d.shown && d.stageBackup && !message.hold){
      output.globalCompositeOperation='copy';output.drawImage(d.stageBackup,0,0);
      output.globalCompositeOperation='source-over';programVisible=d.stageWasVisible;publishDeckCanvas(program,programVisible);
    }
    d.stageBackup?.close();d.stageBackup=null;
    return;
  }
  if(message.type!=='stage' || !d.ready || !d.held || d.playing || d.stageId)return;
  d.stageId=message.id;
  const current=()=>deck===d && d.stageId===message.id && !d.playing;
  try {
    const previous=await createImageBitmap(program);
    if(!current()){previous.close();return;}
    d.stageBackup=previous;d.stageWasVisible=programVisible;
    pfl.stop();audio.silence();
    show(d.held,d.held.displayWidth,d.held.displayHeight);
    const bytes=output.getImageData(0,0,program.width,program.height).data;
    for(let i=0;i<bytes.length;i+=4){const red=bytes[i];bytes[i]=bytes[i+2];bytes[i+2]=red;}
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    if(current())bridge.stageReport({id:message.id,hash:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')});
  }catch(e){if(current())bridge.stageReport({id:message.id,error:e.message});}
});


if (bridge?.onSound) {
  const effects=new StingerPCM();
  let serial=0, voice=null, meter;
  bridge.onSound(async m=>{
    if(m.type==='prime'){
      try{await effects.prepare(m.key,m.url);bridge.soundReport({type:'prepared',id:m.id});}
      catch(e){bridge.soundReport({type:'prepared',id:m.id,error:e.message});}
      return;
    }
    if(m.type==='hold' || m.type==='stop'){
      if(voice!==m.id)return;
      ++serial;clearInterval(meter);audio.stopEffect(m.id);
      const current=serial, phase=m.type==='hold'?'Held':'Stopped';
      // Observe a fresh 1024-sample analyser window after disposing the effect's delay line.
      setTimeout(()=>{if(serial===current)bridge.soundReport({type:'meter',id:m.id,phase,measured:true,...audio.readBus()});},60);
      if(m.type==='stop')voice=null;
      return;
    }
    if(m.type!=='play')return;
    const epoch=++serial;voice=m.id;clearInterval(meter);
    try{
      const cached=effects.buffers.get(m.key);
      if(!cached)throw Error('PCM du stinger à préparer dans les réglages de régie.');
      const buffer=await cached;
      if(epoch!==serial)return;
      await audio.startEffect({...m,buffer});
      if(epoch!==serial)return;
      meter=setInterval(()=>bridge.soundReport({type:'meter',id:m.id,phase:'Playing',measured:true,...audio.readBus()}),40);
    }catch(error){if(epoch===serial)bridge.soundReport({type:'failed',id:m.id,message:error.message});}
  });
}
