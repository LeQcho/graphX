'use strict';

const { randomUUID } = require('node:crypto');

const transportActions = [
  ['take', 'GO / reprendre'], ['cue', 'CUE du clip choisi'], ['next', 'CUE suivant'],
  ['previous', 'CUE précédent'], ['pause', 'Pause'], ['stop', 'Stop vidéo'], ['restart', 'CUE au point IN']
];
const phases = { Idle:'Au repos', Preparing:'Préparation', Cued:'Prêt', Starting:'Démarrage',
  Playing:'Lecture', Pausing:'Mise en pause', Paused:'Pause', Ended:'Terminé', Error:'Erreur' };

function canTake(deck) {
  return !!deck?.decoderConnected && deck.firstFrameReady === true && ['Cued','Paused'].includes(deck.state);
}

function playoutVariables(deck, rundown) {
  const end = deck?.outMs ?? deck?.durationMs;
  const seconds = Number.isFinite(end) && deck.assetId ? Math.ceil(Math.max(0, end - deck.positionMs) / 1000) : null;
  const time = seconds == null ? '—' : [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(v => String(v).padStart(2, '0')).join(':');
  return {
    rundown_v2_armed: rundown?.entries.find(e => e.id === rundown.armedId)?.label || '—',
    rundown_v2_ready: rundown?.ready ? 1 : 0,
    rundown_v2_status: rundown ? (rundown.ready ? 'Prêt' : rundown.reason) : 'Indisponible',
    playout_status: deck ? (phases[deck.state] || deck.state) : 'Indisponible',
    playout_ready: canTake(deck) ? 1 : 0,
    playout_clip: deck?.assets.find(a => a.id === deck.assetId)?.name || '—',
    playout_remaining: time,
    playout_playlist: deck?.playlists.find(p => p.id === deck.selectedPlaylistId)?.name || '—',
    playout_error: deck?.error || '',
    playout_peak_dbfs:deck?.audio?.peak > 0 ? (20*Math.log10(deck.audio.peak)).toFixed(1) : '−∞',
    playout_pfl: deck?.audio?.pfl?.state === 'Listening' ? 'Casque' : 'Arrêtée',
    playout_audio: deck?.audio?.deviceId ? (deck.audio.muted ? 'Muet' : 'Ouvert') : 'Aucune sortie'
  };
}

function playoutDefinitions(instance, colors) {
  const deck = instance.client?.state?.playout;
  const drop = (id, label, values, fallback) => ({ type:'dropdown', id, label, default:fallback,
    choices:values.map(([id,label]) => ({ id, label })) });
  const clips = (deck?.assets || []).map(asset => [asset.id, asset.name]);
  const lists = (deck?.playlists || []).map(list => [list.id, list.name]);
  const rundown = instance.client?.state?.rundown;
  let pending = false;
  function action(name, options, build) {
    return { name, options, callback: async event => {
      const client = instance.client;
      try {
        const observed = client?.online && client.state?.playout;
        if (!observed) throw Error('Lecteur GraphX 2.0 indisponible.');
        const fields = build(event.options, observed);
        if (fields.type === 'playout.take' && !canTake(observed)) throw Error('GO vidéo verrouillé. Attendre la première image du clip cué.');
        // Scope the intent to the snapshot visible on the key at press time. Never refresh to retarget an action.
        const urgent = fields.type === 'playout.stop' || (fields.type === 'audio.set' && fields.muted === true);
        if (pending && !urgent) throw Error('Commande vidéo déjà en cours.');
        if (!urgent) pending = true;
        try {
          await client.request('/api/v2/commands', { ...fields, requestId:randomUUID(),
            sessionId:observed.sessionId, generation:observed.generation });
        } finally { if (!urgent) pending = false; }
        instance.setVariableValues({ last_error:'' });
      } catch (error) {
        const message = error.name === 'AbortError' ? 'Délai dépassé. Vérifier la sortie du lecteur.' : error.message;
        instance.log('warn', message); instance.setVariableValues({ last_error:message });
      }
    }};
  }
  const actions = {
    playoutTransport: action('Lecteur vidéo · CUE / GO / pause / arrêt', [
      drop('operation', 'Transport', transportActions, 'take'),
      { ...drop('assetId', 'Clip pour CUE', [['@first','Premier clip de la playlist'],...clips], '@first'), allowCustom:true }
    ], (o,s) => {
      if (!transportActions.some(([k]) => k === o.operation)) throw Error('Opération de lecture inconnue.');
      const type = 'playout.' + o.operation;
      if (o.operation !== 'cue') return { type };
      const assetId = o.assetId === '@first' ? s.playlist[0] : o.assetId;
      if (!s.assets.some(a => a.id === assetId)) throw Error('Clip absent de la bibliothèque ou playlist vide.');
      return { type, assetId };
    }),
    playoutAudio: action('Lecteur vidéo · ouvrir / couper le son', [
      drop('mode','Commande',[['mute','Couper programme'],['unmute','Rétablir programme'],['gain','Gain programme'],['delay','Retard programme'],['pfl','Écouter le clip au casque'],['pflStop','Arrêter le casque']], 'mute'),
      {type:'number',id:'db',label:'Gain (dB)',default:0,min:-60,max:6},
      {type:'number',id:'ms',label:'Retard (ms)',default:0,min:0,max:500},
      {...drop('deviceId','Casque pour préécoute',(deck?.audio?.devices || []).filter(d=>d.deviceId !== 'graphx:embedded').map(d=>[d.deviceId,d.label]),''),allowCustom:true}
    ], o => {
      if(o.mode === 'gain') return {type:'audio.set',gain:10**(Number(o.db)/20)};
      if(o.mode === 'delay') return {type:'audio.set',delayMs:Number(o.ms)};
      if(o.mode === 'pfl' || o.mode === 'pflStop') return {type:'audio.pfl',enabled:o.mode==='pfl',deviceId:o.deviceId || ''};
      return {type:'audio.set',muted:o.mode !== 'unmute'};
    }),
    playoutPlaylist: action('Lecteur vidéo · sélectionner une playlist', [
      { ...drop('playlistId', 'Playlist', lists, lists[0]?.[0] || ''), allowCustom:true }
    ], (o,s) => {
      if (!s.playlists.some(p => p.id === o.playlistId)) throw Error('Playlist introuvable.');
      return { type:'playlist.select', playlistId:o.playlistId };
    })
  };
  const bool = (name, color, read) => ({ type:'boolean', name, options:[],
    defaultStyle:{ bgcolor:color, color:colors.dark },
    callback:() => !!(instance.client?.online && instance.client.state?.playout && read(instance.client.state.playout)) });
  actions.rundownMixed = {
    name:'Conducteur mixte · armer / GO / désarmer',
    options:[drop('operation','Opération',[['go','GO du top armé'],['next','Armer suivant'],['previous','Armer précédent'],['arm','Armer le top choisi'],['disarm','Désarmer']], 'go'),
      { ...drop('id','Top fixe à armer',(rundown?.entries || []).filter(e => e.kind !== 'note').map(e => [e.id,e.label]), ''), allowCustom:true }],
    callback:async event => {
      const client=instance.client, s=client?.state?.rundown;
      try {
        if (!client?.online || !s) throw Error('Conducteur mixte indisponible.');
        const type=event.options.operation;
        if (type === 'go' && !s.ready) throw Error(s.reason || 'Aucun top prêt.');
        const id=type === 'go' ? s.armedId : type === 'arm' ? event.options.id : null;
        await client.request('/api/v2/rundown/commands',{ type,requestId:randomUUID(),sessionId:s.sessionId,epoch:s.epoch,...(id?{id}:{}) });
        instance.setVariableValues({last_error:''});
      } catch(e) { instance.log('warn',e.message); instance.setVariableValues({last_error:e.message}); }
    }
  };
  const feedbacks = {
    rundownMixedReady:{ type:'boolean',name:'Conducteur mixte · top prêt',options:[],defaultStyle:{bgcolor:colors.mint,color:colors.dark},
      callback:() => !!(instance.client?.online && instance.client.state?.rundown?.ready) },
    playoutReady:bool('Lecteur vidéo · première image prête pour GO', colors.mint, canTake),
    playoutPlaying:bool('Lecteur vidéo · en lecture sur la sortie GraphX', colors.red, s => s.state === 'Playing'),
    playoutPfl:bool('Lecteur vidéo · préécoute casque active',colors.mint,s=>s.audio?.pfl?.state==='Listening'),
    playoutMuted:bool('Lecteur vidéo · programme audio muet', colors.amber, s => s.audio?.muted || !s.audio?.deviceId),
    playoutFault:bool('Lecteur vidéo · décodeur indisponible ou en erreur', colors.amber, s => !s.decoderConnected || s.state === 'Error')
  };
  return { actions, feedbacks };
}

function playoutPresets(button, feedback, variable, colors) {
  const group = '11 · Lecteur vidéo';
  const mixed = '12 · Conducteur mixte';
  for (const [operation,label] of [['go','GO MIXTE'],['next','ARMER SUIVANT'],['previous','ARMER PRÉCÉDENT'],['disarm','DÉSARMER']]) {
    const isGo = operation === 'go';
    button('mixed_'+operation,mixed,label,isGo ? label+'\n'+variable('rundown_v2_armed') : label,
      'rundownMixed',{operation,id:''},isGo ? [feedback('rundownMixedReady',{},colors.mint)] : []);
  }
  for (const [operation,label] of transportActions) {
    const isTake = operation === 'take';
    button('playout_' + operation, group, label, isTake ? 'GO VIDÉO\n' + variable('playout_clip') : label,
      'playoutTransport', { operation, assetId:'@first' }, isTake ? [
        feedback('playoutReady', {}, colors.mint), feedback('playoutPlaying', {}, colors.red),
        feedback('playoutFault', {}, colors.amber)] : []);
  }
  button('playout_mute', group, 'Couper le son vidéo', 'MUTE VIDÉO', 'playoutAudio', { mode:'mute' },
    [feedback('playoutMuted', {}, colors.amber)]);
  button('playout_status', group, 'État du lecteur', variable('playout_status') + '\n' + variable('playout_remaining'), null);
}

module.exports = { playoutVariables, playoutDefinitions, playoutPresets };
