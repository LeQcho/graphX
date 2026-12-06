import {installCatalog} from './playout-catalog.mjs';
import {formatTimecode} from './timecode.mjs';
const $ = id => document.getElementById(id);
const layerControls=Array.from({length:8},(_,index)=>{
  const label=document.createElement('label'),name=document.createElement('span'),select=document.createElement('select');
  name.textContent='Couche '+(index+1);
  select.append(new Option('Conserver','keep'),new Option('Masquer puis réafficher','hide'),new Option('Retirer','remove'));
  label.append(name,select);$('clip-layers').append(label);return {name,select};
});
const labels = {
  Idle: 'Au repos', Preparing: 'Préparation en cours', Cued: 'Prêt', Starting: 'Démarrage',
  Playing: 'En lecture', Pausing: 'Mise en pause', Paused: 'En pause', Ended: 'Terminé', Error: 'Erreur'
};
let deck = null;
let online = false;
let selectedId = null;
let pending = false;
let uploading = false;
let proxyBusy = false;
let catalogKey, playlistKey, listsKey, trimKey, audioKey;
let mediaById = new Map();
let lastPulse = 0;
let outputFps = 50;
let frameUrl = '';
let frameKey = '';
let freshFrame = 0;
let previewKey, lastPreview;

function timestamp(ms) {
  if (!Number.isFinite(ms)) return '—';
  const ticks = Math.floor(Math.max(0, ms) / 100);
  return [Math.floor(ticks / 36000), Math.floor(ticks / 600) % 60, Math.floor(ticks / 10) % 60]
    .map(v => String(v).padStart(2, '0')).join(':') + '.' + ticks % 10;
}

function notify(message, error = false) {
  $('notice').hidden = !message;
  $('notice').dataset.error = String(error);
  $('notice').textContent = message;
}

function selected() { return mediaById.get(selectedId); }
function clickable(id, enabled) { $(id).disabled = !enabled; }

function button(text, label, callback, className) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = className; b.textContent = text; b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', callback);
  return b;
}

function drawList(list, nodes, placeholder) {
  if (!nodes.length) {
    const row = document.createElement('li');
    row.className = 'empty'; row.textContent = placeholder; nodes.push(row);
  }
  list.replaceChildren(...nodes);
}

function selectAsset(id) { selectedId = id; draw(); }

function libraryRow(asset) {
  const row = document.createElement('li');
  const b = button(asset.name, 'Sélectionner ' + asset.name, () => selectAsset(asset.id), 'row');
  b.setAttribute('aria-pressed', String(asset.id === selectedId));
  const size = document.createElement('small');
  size.textContent = [asset.mime, Math.max(1, Math.round(asset.bytes / 1024)).toLocaleString('fr') + ' Kio'].join(' · ');
  b.append(size); row.append(b); return row;
}

function replacePlaylist(transform) {
  if (!deck) return;
  const expectedIds = [...deck.playlist];
  const ids = [...expectedIds]; transform(ids);
  return command('playlist.set', { playlistId:deck.selectedPlaylistId, ids, expectedIds });
}

function playlistRow(id, index) {
  const row = document.createElement('li');
  row.dataset.index = index; row.draggable = online && !pending;
  const name = mediaById.get(id)?.name || 'Média indisponible';
  const b = button((index + 1) + '. ' + name, 'Sélectionner ' + name, () => selectAsset(id), 'row');
  b.setAttribute('aria-pressed', String(id === selectedId)); row.append(b);
  for (const [direction, glyph, action] of [[-1,'↑','Monter'],[1,'↓','Descendre'],[0,'×','Retirer']]) {
    const move = button(glyph, action + ' « ' + name + ' »', () => replacePlaylist(ids => {
      if (!direction) ids.splice(index, 1);
      else [ids[index], ids[index + direction]] = [ids[index + direction], ids[index]];
    }), 'row-control');
    move.disabled = pending || !online || index + direction < 0 || index + direction >= deck.playlist.length;
    row.append(move);
  }
  return row;
}

function showLists() {
  const filter = $('filter').value.toLocaleLowerCase('fr');
  const library = JSON.stringify([deck?.assets, selectedId, filter]);
  if (library !== catalogKey) {
    catalogKey = library;
    drawList($('catalog'), [...mediaById.values()].filter(a => [a.name,a.folder,a.category].some(v=>v?.toLocaleLowerCase('fr').includes(filter))).map(libraryRow),
      filter ? 'Aucun résultat.' : 'Importez un clip pour préparer sa lecture.');
  }
  const lists = JSON.stringify([deck?.selectedPlaylistId, deck?.playlists?.map(p => [p.id, p.name, p.mode,p.group])]);
  if (lists !== listsKey) {
    listsKey = lists;
    const groups = new Map(), options = [];
    for (const list of deck?.playlists || []) {
      const option = new Option(list.name,list.id);
      if (!list.group) { options.push(option); continue; }
      if (!groups.has(list.group)) {
        const group = document.createElement('optgroup'); group.label=list.group;
        groups.set(list.group,group); options.push(group);
      }
      groups.get(list.group).append(option);
    }
    $('list-select').replaceChildren(...options);
    $('list-select').value = deck?.selectedPlaylistId || '';
    $('list-mode').value = deck?.playlists.find(p => p.id === deck.selectedPlaylistId)?.mode || 'manual';
  }
  const queue = JSON.stringify([deck?.playlist, [...mediaById.values()].map(a => a.name), selectedId, online, pending]);
  if (queue !== playlistKey) {
    playlistKey = queue;
    drawList($('playlist'), (deck?.playlist || []).map(playlistRow), 'Playlist vide.');
  }
}

function showAudioPairs(channels, selectedPair=1) {
  const pairs=Math.max(1,Math.floor((channels || 2)/2));
  const select=$('channel-pair');
  select.replaceChildren(...Array.from({length:pairs},(_,index)=>new Option(`${index*2+1} / ${index*2+2}`,String(index+1))));
  if(!channels && selectedPair>1)select.add(new Option(`${selectedPair*2-1} / ${selectedPair*2} · mémorisée`,String(selectedPair)));
  select.value=String(selectedPair);if(!select.value)select.value='1';
}
function showSettings() {
  const a = selected();
  const key = JSON.stringify([deck?.sessionId, selectedId, a?.inMs, a?.outMs, a?.hold, a?.loop, a?.clipGain,a?.fadeInMs,a?.fadeOutMs,a?.layerPolicies]);
  if (key !== trimKey) {
    trimKey = key;
    $('fade-in').value=a?.fadeInMs ?? 0; $('fade-out').value=a?.fadeOutMs ?? 0;
    $('clip-gain').value = Math.max(-60,20*Math.log10(a?.clipGain ?? 1)).toFixed(2);
    $('in').value = (a?.inMs ?? 0) / 1000;
    $('out').value = a?.outMs == null ? '' : a.outMs / 1000;
    $('hold').checked = a?.hold ?? true;
    $('loop').checked = a?.loop ?? false;
    layerControls.forEach(({select},i)=>{select.value=a?.layerPolicies?.[i]??'keep';});
  }
  const audio = deck?.audio;
  const signature = JSON.stringify([deck?.sessionId, audio?.devices, audio?.deviceId, audio?.gain, audio?.delayMs,audio?.channelPair,audio?.channels]);
  if (signature !== audioKey) {
    audioKey = signature;
    const none = new Option('Aucune sortie • silence', '');
    const devices = (audio?.devices || []).filter(d => d.deviceId);
    $('device').replaceChildren(none, ...devices.map(d => new Option(d.label || d.deviceId, d.deviceId)));
    if (audio?.deviceId && !devices.some(d => d.deviceId === audio.deviceId)) {
      $('device').add(new Option('Sortie indisponible', audio.deviceId));
    }
    $('device').value = audio?.deviceId || '';
    showAudioPairs(audio?.channels,audio?.channelPair);
    const headphone=$('pfl-device').value;
    $('pfl-device').replaceChildren(new Option('Choisir un casque',''),...devices.filter(d=>d.deviceId !== audio?.deviceId && d.deviceId !== 'graphx:embedded').map(d=>new Option(d.label,d.deviceId)));
    $('pfl-device').value=[...$('pfl-device').options].some(o=>o.value===headphone) ? headphone : '';
    $('audio-delay').value=audio?.delayMs || 0;
    $('gain').value = Math.max(-60, 20 * Math.log10(audio?.gain ?? 1)).toFixed(2);
  }
  const db=v=>v>0 ? (20*Math.log10(v)).toFixed(1)+' dBFS' : '−∞ dBFS';
  $('peak').value = online ? Math.min(1,audio?.leftPeak || 0) : 0;
  $('right-peak').value = online ? Math.min(1,audio?.rightPeak || 0) : 0;
  $('audio-levels').textContent=online && audio ? 'RMS '+db(audio.rms)+' · Max G '+db(audio.leftHold)+' / D '+db(audio.rightHold)+(audio.overload?' · SATURATION':'') : '—';
  $('reset-peaks').disabled=!online || (!audio?.leftHold && !audio?.rightHold && !audio?.overload);
  $('discover').disabled=!online || !deck?.decoderConnected || ['Playing','Starting','Pausing'].includes(deck?.state) || audio?.discovery==='pending';
  $('discover-status').textContent=audio?.discoveryError || ({pending:'Autorisation macOS en attente',done:'Inventaire actualisé'}[audio?.discovery] || '');
  const pfl=audio?.pfl;
  const listening=!!pfl?.id;
  $('pfl-toggle').disabled=!online || !deck?.decoderConnected || (!listening && (deck.state !== 'Cued' || !$('pfl-device').value));
  $('pfl-device').disabled=listening || !online;
  $('pfl-toggle').textContent=listening ? 'Arrêter la préécoute' : 'Écouter le clip cué';
  $('pfl-status').textContent=pfl?.error || ({Off:'Arrêtée',Preparing:'Préparation',Listening:'Écoute casque',Error:'Erreur'}[pfl?.state] || 'Arrêtée');
  $('pfl-peak').value=online ? Math.min(1,pfl?.peak || 0) : 0;
  $('mute').textContent = audio?.muted ? 'Rétablir le son' : 'Couper le son';
  $('audio-status').textContent = audio?.routeError || audio?.profileWarning || (!online ? 'Inconnu' : !audio?.deviceId ? 'Aucune sortie' : audio.muted ? 'Muet' : 'Sortie active');
}

function draw() {
  const connected = online && !!deck;
  const available = connected && !pending;
  const decoder = available && deck.decoderConnected;
  const phase = deck?.state || 'Idle';
  const a = selected();
  const clip = mediaById.get(deck?.assetId);
  const ready = !!(connected && deck.decoderConnected && deck.firstFrameReady && ['Cued','Paused'].includes(phase));
  $('connection').textContent = online ? 'Moteur connecté' : 'Moteur déconnecté';
  $('backend').textContent = connected ? (deck.decoderConnected ? 'Décodeur connecté' : 'Décodeur indisponible • le lecteur requiert le moteur macOS') : 'État du décodeur inconnu';
  $('current-asset').textContent = clip?.name || 'Aucun clip';
  $('selection').textContent = a?.name || 'Aucun média sélectionné';
  $('phase').textContent = connected ? (labels[phase] || phase) : 'Déconnecté';
  $('phase').dataset.ready = String(ready); $('phase').dataset.phase = phase;
  const problem = typeof deck?.error === 'string' ? deck.error : deck?.error?.message;
  $('gate').textContent = !connected ? 'GO verrouillé • connexion indisponible'
    : !deck.decoderConnected ? 'GO verrouillé • décodeur indisponible'
    : problem ? 'GO verrouillé • ' + problem : phase === 'Playing' ? 'Lecture sur la sortie GraphX'
    : ready ? (phase==='Paused' ? 'Image en pause à '+timestamp(deck.positionMs) : 'Image prête · PTS '+deck.framePtsMs.toLocaleString('fr',{maximumFractionDigits:3})+' ms')+' • '+(deck.takeGate || 'GO autorisé') : phase === 'Preparing' ? 'GO verrouillé • attente de la première image'
    : phase === 'Idle' || phase === 'Ended' ? 'GO verrouillé • préparer un clip avec CUE' : 'GO verrouillé';
  $('take').textContent = phase === 'Paused' ? 'Reprendre' : 'GO vidéo';
  const out = deck?.outMs ?? deck?.durationMs;
  const position = deck?.positionMs;
  $('position').textContent = connected && clip ? timestamp(position) : '—';
  $('clip-timecode').textContent = connected && clip ? 'TC non-drop · '+formatTimecode(position,outputFps)+' · '+outputFps.toLocaleString('fr',{maximumFractionDigits:2})+' i/s' : '';
  $('remaining').textContent = connected && clip && out > 0 ? timestamp(out - position) : '—';
  $('timeline').max = Math.max(1, out - (deck?.inMs || 0) || 1);
  $('timeline').value = Math.max(0, (position || 0) - (deck?.inMs || 0));
  clickable('restore-pick', available && !uploading && ['Idle','Error'].includes(phase));
  clickable('take', ready && available && !deck?.takeGate); clickable('pause', decoder && phase === 'Playing');
  clickable('stop', connected && phase !== 'Idle'); clickable('import', connected && !uploading);
  const active = ['Starting','Playing','Pausing'].includes(phase);
  const editable = !!(available && a && !(active && deck.assetId === a.id));
  $('mov-proxy').hidden = a?.mime !== 'video/quicktime';
  $('mov-proxy').disabled = !editable || proxyBusy || !deck?.decoderConnected;
  clickable('remove-asset',available && !!a && !uploading);
  clickable('remove-list',available && deck.playlists.length>1);
  $('trim').disabled = !editable; clickable('save', editable);
  clickable('cue', decoder && !!a && !['Starting','Playing','Pausing'].includes(phase));
  const next = connected && deck.nextCue;
  const nextClip = next && mediaById.get(next.assetId);
  $('standby-status').textContent = next ? (nextClip?.name || 'Clip suivant') + ' • ' +
    (next.state==='Cued' ? 'image prête à '+timestamp(next.framePtsMs) : next.state==='Error' ? next.error : 'décodage en cours')
    : 'Aucune préparation suivante.';
  $('standby-gate').textContent = next?.state==='Cued' ? (deck.nextGates?.promote || deck.nextGates?.take || 'GO suivant disponible.') : '';
  const nextImage = $('standby-image');
  if (next?.state==='Cued') {
    const url = '/api/v2/playout/next-preview.png?nextId='+encodeURIComponent(next.id);
    if(nextImage.getAttribute('src')!==url){nextImage.hidden=true;nextImage.onload=()=>{nextImage.hidden=false;};nextImage.src=url;}
  } else {nextImage.onload=null;nextImage.hidden=true;nextImage.removeAttribute('src');}
  clickable('cue-next', decoder && !!a); clickable('cancel-next', decoder && !!next);
  clickable('promote-next', decoder && !!next && deck.nextGates?.promote===null);
  clickable('take-next', decoder && !!next && deck.nextGates?.take===null);
  clickable('append', available && a);
  for (const id of ['create-list','rename-list','list-select','list-mode']) clickable(id, available);
  clickable('restart', decoder && clip && !active);
  const list = deck?.playlist || [], idx = deck?.playlistCursor ?? -1;
  clickable('next', decoder && !active && list.length > 0 && idx < list.length - 1);
  clickable('previous', decoder && !active && idx > 0);
  clickable('seek-submit', decoder && ['Paused','Cued','Ended'].includes(phase));
  clickable('frame-prev',decoder && phase==='Cued' && deck.framePtsMs>deck.inMs);
  clickable('frame-next',decoder && phase==='Cued' && Number.isFinite(deck.frameEndMs) && Math.ceil(deck.frameEndMs)<out);
  $('routing').disabled = !decoder; clickable('mute', connected && !!deck.audio);
  showLists(); showSettings(); refreshCatalog(available);
  displayCueFrame(connected && deck.decoderConnected && deck.firstFrameReady && deck.assetId === selectedId ? deck : null);
  const identity = connected && deck.decoderConnected ? JSON.stringify([deck.sessionId, deck.generation, deck.instanceId, phase]) : '';
  if (frameKey !== identity) {
    frameKey = identity; freshFrame = 0;
    $('program-frame').hidden = true; $('screen-message').hidden = false;
    $('screen-message').textContent = connected && deck.decoderConnected ? 'Acquisition du retour…' : 'Retour indisponible';
    $('monitor-status').textContent = 'En attente';
  }
}

function accept(snapshot) {
  if (!snapshot?.sessionId) { online = false; draw(); return; }
  if (deck?.sessionId === snapshot.sessionId && snapshot.revision < deck.revision) return;
  deck = snapshot; mediaById = new Map(deck.assets.map(a => [a.id, a]));
  if (!selectedId || !mediaById.has(selectedId)) selectedId = deck.assetId || deck.assets[0]?.id || null;
  online = true; draw();
}

async function post(path, body, contentType) {
  const response = await fetch(path, { method:'POST', headers:{ 'Content-Type':contentType }, body });
  const result = await response.json();
  if (!response.ok) throw Error(result.message || result.error || 'HTTP ' + response.status);
  return result;
}

let operation = 0;
async function command(type, fields = {}) {
  if (!online || !deck || (pending && type !== 'playout.stop')) return;
  const { sessionId, generation } = deck;
  const ticket = ++operation;
  pending = true; notify(''); draw();
  try {
    const requestId = crypto.randomUUID();
    const result = await post('/api/v2/commands', JSON.stringify({ type, requestId, sessionId, generation, ...fields }), 'application/json');
    if (ticket === operation && online && deck.sessionId === sessionId) {
      accept(result.playout);
      if (type === 'playout.configure') notify('Réglages du clip enregistrés.');
      if (type === 'asset.remove') notify('Média retiré de la bibliothèque.');
      if (type === 'playlist.delete') notify('Playlist supprimée.');
    }
  } catch (e) {
    if (ticket === operation) { listsKey = undefined; notify(e.message, true); }
  } finally { if (ticket === operation) { pending = false; draw(); } }
}

async function importFiles(files,replaceId=null) {
  if (!files.length || uploading || !online) return;
  uploading = true; draw(); const session = deck?.sessionId;
  try {
    const problems=[];
    for (const file of files) {
      if (!online || session !== deck?.sessionId) throw Error('Connexion au moteur modifiée. Import interrompu.');
      notify('Import de ' + file.name + '…');
      const ext = file.name.split('.').pop().toLowerCase();
      const mime = { mov:'video/quicktime', mp4:'video/mp4', m4v:'video/mp4', webm:'video/webm' }[ext];
      if (!mime) throw Error('Formats acceptés : MOV, MP4, M4V et WebM.');
      const query = new URLSearchParams({name:file.name});
      if (replaceId) query.set('replace',replaceId);
      const result = await post('/api/v2/assets?' + query, file, mime);
      if (result.proxyError) problems.push(file.name+' • '+result.proxyError);
      if (online && deck?.sessionId === session) selectAsset(result.asset.id);
    }
    if(problems.length) notify('Originaux importés. Dérivé de lecture à préparer : '+problems.join(' / '), true);
    else notify(replaceId ? 'Original retrouvé et empreinte vérifiée.' : files.length === 1 ? 'Clip importé.' : files.length + ' clips importés.');
  } catch (e) { notify(e.message, true); } finally { uploading = false; draw(); }
}
$('files').onchange = () => {
  const files = Array.from($('files').files); $('files').value = '';
  return importFiles(files);
};
const refreshCatalog = installCatalog({state:()=>deck,selected,online:()=>online,command,notify,importFiles});
let restoreSession;
$('restore-pick').onclick = () => $('restore-file').click();
$('restore-file').onchange = () => {
  const file = $('restore-file').files[0];
  if (!file) return;
  restoreSession = deck?.sessionId;
  $('restore-label').textContent = 'Archive choisie : ' + file.name;
  $('restore-dialog').returnValue='cancel';
  $('restore-dialog').showModal();
};
$('restore-dialog').onclose = async () => {
  const file = $('restore-file').files[0]; $('restore-file').value = '';
  if (!file || $('restore-dialog').returnValue !== 'restore') return;
  if (!online || deck.sessionId !== restoreSession) { notify('La session du moteur a changé.', true); return; }
  uploading = true; draw(); notify('Restauration de la bibliothèque vidéo…');
  try {
    await post('/api/v2/archive', file, 'application/octet-stream');
    notify('Bibliothèque vidéo restaurée.');
  } catch (e) { notify(e.message, true); } finally { uploading = false; draw(); }
};
$('mov-proxy').onclick = async () => {
  const asset = selected();
  if (!asset || asset.mime !== 'video/quicktime' || proxyBusy) return;
  proxyBusy=true;draw();notify('Préparation du dérivé de '+asset.name+'…');
  try {
    await post('/api/v2/playout-proxy/'+encodeURIComponent(asset.id),'{}','application/json');
    notify('Dérivé de lecture prêt pour '+asset.name+'.');
  } catch(e) { notify(e.message,true); } finally {proxyBusy=false;draw();}
};
$('import').onclick = () => $('files').click();
$('append').onclick = () => replacePlaylist(ids => ids.push(selectedId));
let removal;
function confirmRemoval(title,description,type,fields){
  removal={type,fields,sessionId:deck.sessionId};
  $('remove-title').textContent=title;
  $('remove-description').textContent=description;
  $('remove-dialog').returnValue='cancel';
  $('remove-dialog').showModal();
}
$('remove-asset').onclick=()=>{
  const asset=selected();if(!asset)return;
  const occurrences=deck.playlists.reduce((sum,list)=>sum+list.ids.filter(id=>id===asset.id).length,0);
  const scopes=occurrences ? ` Retirer aussi ${occurrences} occurrence(s) des playlists.` : '';
  confirmRemoval('Retirer « '+asset.name+' » ?', 'Ce média quittera la bibliothèque.'+scopes+' Les fichiers sur disque restent disponibles.',
    'asset.remove',{assetId:asset.id,expectedOccurrences:occurrences});
};
$('remove-list').onclick=()=>{
  const list=deck.playlists.find(item=>item.id===deck.selectedPlaylistId);if(!list)return;
  confirmRemoval('Supprimer « '+list.name+' » ?', 'Cette playlist et ses règles de transition seront supprimées. Les clips restent dans la bibliothèque.',
    'playlist.delete',{playlistId:list.id});
};
$('remove-dialog').onclose=()=>{
  const checked=removal;removal=null;
  if(!checked || $('remove-dialog').returnValue!=='remove')return;
  if(deck?.sessionId!==checked.sessionId){notify('Le moteur a changé. Vérifie le retrait et réessaie.',true);return;}
  return command(checked.type,checked.fields);
};
$('filter').oninput = draw;
$('list-select').onchange = e => command('playlist.select', { playlistId:e.target.value });
$('list-mode').onchange = e => command('playlist.mode', { playlistId:deck.selectedPlaylistId, mode:e.target.value });
$('list-form').onsubmit = async e => {
  e.preventDefault();
  await command('playlist.create', { name:$('list-name').value.trim() });
};
$('rename-list').onclick = () => {
  if ($('list-form').reportValidity()) command('playlist.rename', { playlistId:deck.selectedPlaylistId, name:$('list-name').value.trim() });
};
function points() {
  const inMs = Math.round($('in').valueAsNumber * 1000);
  const outMs = $('out').value === '' ? null : Math.round($('out').valueAsNumber * 1000);
  if (!Number.isFinite(inMs) || (outMs != null && (!Number.isFinite(outMs) || outMs <= inMs))) throw Error('OUT doit suivre IN.');
  const fadeInMs=$('fade-in').valueAsNumber, fadeOutMs=$('fade-out').valueAsNumber;
  if (![fadeInMs,fadeOutMs].every(ms=>Number.isSafeInteger(ms) && ms>=0 && (outMs===null || ms<=outMs-inMs)))
    throw Error('Chaque fondu doit tenir dans les points IN/OUT du clip.');
  return { assetId:selectedId, inMs, outMs, fadeInMs, fadeOutMs, clipGain:Math.min(2,10 ** ($('clip-gain').valueAsNumber/20)), loop:$('loop').checked, hold:$('hold').checked,
    layerPolicies:layerControls.map(({select})=>select.value) };
}
function configure(type) {
  if (!$('cue-form').reportValidity()) return;
  try { command(type, points()); } catch (e) { notify(e.message, true); }
}
$('cue-next').onclick = () => {
  if (!$('cue-form').reportValidity()) return;
  try { command('playout.cueNext', {...points(), expectedNextId:deck.nextCue?.id || null}); }
  catch(e) { notify(e.message, true); }
};
for (const [id,type] of [['cancel-next','cancelNext'],['promote-next','promoteNext'],['take-next','takeNext']]) {
  $(id).onclick = () => command('playout.'+type,{nextId:deck.nextCue?.id});
}
$('cue-form').onsubmit = e => { e.preventDefault(); configure('playout.cue'); };
$('save').onclick = () => configure('playout.configure');
for (const name of ['take','pause','stop','previous','next','restart']) {
  $(name).onclick = () => command('playout.' + name);
}
$('seek-form').onsubmit = e => { e.preventDefault(); command('playout.seek', { positionMs:Math.round($('seek').valueAsNumber * 1000) }); };
$('frame-prev').onclick=()=>command('playout.step',{direction:-1});
$('frame-next').onclick=()=>command('playout.step',{direction:1});
$('device').onchange = () => {
  const saved=deck?.audio?.routeProfiles?.find(p=>p.deviceId === $('device').value);
  $('gain').value=Math.max(-60,20*Math.log10(saved?.gain ?? 1)).toFixed(2);
  $('audio-delay').value=saved?.delayMs ?? 0;
  showAudioPairs($('device').value===deck?.audio?.deviceId ? deck.audio.channels : 0,saved?.channelPair);
};
$('audio-form').onsubmit = e => {
  e.preventDefault();
  command('audio.set', { deviceId:$('device').value, channelPair:Number($('channel-pair').value), ...(!$('device').value ? { muted:true } : {}), gain:Math.min(2, 10 ** ($('gain').valueAsNumber / 20)), delayMs:$('audio-delay').valueAsNumber });
};
$('discover').onclick = () => command('audio.discover',{allowMicrophone:true});
$('pfl-device').onchange = draw;
$('pfl-toggle').onclick = () => command('audio.pfl', { enabled:!deck?.audio?.pfl?.id, deviceId:$('pfl-device').value });
$('mute').onclick = () => command('audio.set', { muted:!deck?.audio?.muted });
$('reset-peaks').onclick = () => command('audio.resetPeaks');
document.addEventListener('keydown', e => {
  if (e.repeat && e.target.closest?.('button') && ['Enter',' '].includes(e.key)) e.preventDefault();
});

const events = new EventSource('/api/events?heartbeat=1');
events.onmessage = event => {
  lastPulse = performance.now();
  try {
    const state=JSON.parse(event.data);
    const fps=state.project?.settings?.fps;
    if(Number.isFinite(fps) && fps>0) outputFps=fps===29.97?30000/1001:fps===59.94?60000/1001:fps;
    layerControls.forEach(({name},i)=>{
      const base='Couche '+(i+1),custom=state.project?.layerNames?.[i],text=custom && custom!==base?base+' · '+custom:base;
      if(name.textContent!==text)name.textContent=text;
    });
    accept(state.playout);
  } catch { online = false; draw(); }
};
events.addEventListener('heartbeat', () => { lastPulse = performance.now(); });
events.onerror = () => { online = false; draw(); };
setInterval(() => { if (online && performance.now() - lastPulse > 4000) { online = false; draw(); } }, 500);

function displayCueFrame(snapshot) {
  const identity = snapshot ? JSON.stringify([snapshot.sessionId, snapshot.generation]) : '';
  if (previewKey === identity) return;
  previewKey = identity;
  if (lastPreview) { URL.revokeObjectURL(lastPreview); lastPreview = null; }
  $('preview-box').hidden = true; $('cue-frame').removeAttribute('src');
  if (!snapshot) return;
  fetch('/api/v2/playout/preview.png?generation=' + snapshot.generation, { cache:'no-store', signal:AbortSignal.timeout(2200) })
    .then(async r => {
      if (!r.ok || !r.headers.get('Content-Type')?.startsWith('image/png')) return;
      const blob = await r.blob();
      if (previewKey !== identity || !online) return;
      lastPreview = URL.createObjectURL(blob);
      $('cue-frame').src = lastPreview; $('preview-box').hidden = false;
    }).catch(() => {});
}

async function monitor() {
  const key = frameKey;
  if (key && online && !document.hidden) {
    try {
      const response = await fetch('/api/v2/playout/frame.png?generation=' + deck.generation, { cache:'no-store', signal:AbortSignal.timeout(2200) });
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/png')) throw Error();
      const blob = await response.blob();
      if (key === frameKey && online) {
        const previous = frameUrl; frameUrl = URL.createObjectURL(blob);
        $('program-frame').src = frameUrl; $('program-frame').hidden = false;
        $('screen-message').hidden = true; $('monitor-status').textContent = 'Retour moteur';
        if (previous) URL.revokeObjectURL(previous);
        freshFrame = performance.now();
      }
    } catch {
      if (key === frameKey && performance.now() - freshFrame > 2000) {
        $('program-frame').hidden = true; $('screen-message').hidden = false;
        $('screen-message').textContent = 'Retour indisponible'; $('monitor-status').textContent = 'Indisponible';
      }
    }
  }
  setTimeout(monitor, 500);
}
draw(); monitor();
