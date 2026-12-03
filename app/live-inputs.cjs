'use strict';
const {randomUUID} = require('node:crypto');

// Only signaling passes through HTTP. Each renderer receives the video track
// from the Studio that owns it, including renderers opened after GO.
function createLiveInputs(onChange) {
  const studios = new Map(), sources = new Map(), pending = new Map();
  const validSession = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
  function forget(id) {
    if (!sources.delete(id)) return false;
    for (const offer of pending.values()) {
      if (offer.id === id) offer.finish(null);
    }
    return true;
  }
  function retain(allowed) {
    let changed = false;
    for (const id of sources.keys()) if (!allowed.has(id)) changed = forget(id) || changed;
    if (changed) onChange();
  }
  function attach(session, response) {
    if (!validSession(session)) return;
    studios.set(session, response);
    response.once('close', () => {
      if (studios.get(session) !== response) return;
      studios.delete(session);
      let changed = false;
      for (const [id, source] of sources) if (source.session === session) changed = forget(id) || changed;
      if (changed) onChange();
    });
  }
  async function signal(message, allowed, response) {
    const {type, id, session, sdp, ticket} = message;
    if (!allowed.has(id)) throw Error('Cette source vidéo a été retirée.');
    const source = sources.get(id);
    if (type === 'publish') {
      if (!studios.has(session)) throw Error('Reconnecte le Studio avant de partager.');
      if (source) throw Error('Cette source est déjà connectée.');
      const generation = randomUUID();
      sources.set(id, {session, generation, label:String(message.label || 'Entrée vidéo').slice(0,160)});
      onChange();
      return {generation};
    }
    if (!source) throw Error('Source vidéo déconnectée.');
    if (type === 'stop' || type === 'answer') {
      if (source.session !== session || source.generation !== message.generation) throw Error('La connexion de cette source a changé.');
      if (type === 'stop') { forget(id); onChange(); return {}; }
      const offer = pending.get(ticket);
      if (!offer || offer.id !== id) throw Error('La demande vidéo a expiré.');
      offer.finish(typeof sdp === 'string' && sdp.length <= 49152 ? sdp : null);
      return {};
    }
    if (type !== 'offer' || source.generation !== message.generation || typeof sdp !== 'string' || !sdp.length || sdp.length > 49152)
      throw Error('Demande vidéo invalide.');
    if (pending.size >= 64) throw Error('Trop de connexions vidéo en préparation.');
    const owner = studios.get(source.session);
    if (!owner || owner.destroyed) throw Error('Le Studio de capture a été fermé.');
    const key = randomUUID();
    const answer = await new Promise(resolve => {
      function finish(value) {
        clearTimeout(timer);
        response.off('close', cancel);
        pending.delete(key);
        resolve(value);
      }
      const cancel = () => finish(null);
      const timer = setTimeout(cancel, 7000);
      pending.set(key, {id, finish});
      response.once('close', cancel);
      owner.write('event: live-offer\ndata: '+JSON.stringify({id, generation:source.generation, ticket:key, sdp})+'\n\n');
    });
    if (!answer) throw Error('Connexion vidéo interrompue ou expirée.');
    return {sdp:answer};
  }
  function snapshot() {
    return Object.fromEntries([...sources].map(([id, {generation, label}]) => [id, {generation, label}]));
  }
  return {attach, signal, retain, snapshot, has:id=>sources.has(id)};
}
module.exports = {createLiveInputs};
