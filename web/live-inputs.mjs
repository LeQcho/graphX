const captures = new Map(), receivers = new Map();
let available = {}, wanted = new Set();
export const studioSession = crypto.randomUUID();

async function signal(message, abort) {
  const response = await fetch('/api/live-input', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(message), signal:abort
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}

function player() {
  const video = document.createElement('video');
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  return video;
}

// Gather the local candidates before exchanging SDP. All participants are on
// the production computer, so this does not require a STUN or TURN service.
async function describe(peer, description) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete') await new Promise(resolve => {
    function finish() {
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', changed);
      resolve();
    }
    function changed() { if (peer.iceGatheringState === 'complete') finish(); }
    const timer = setTimeout(finish, 1500);
    peer.addEventListener('icegatheringstatechange', changed);
  });
  return peer.localDescription.sdp;
}

function releaseCapture(id) {
  const capture = captures.get(id);
  if (!capture) return;
  captures.delete(id);
  for (const peer of capture.peers) peer.close();
  for (const track of capture.stream.getTracks()) track.stop();
  capture.video.srcObject = null;
}

export function ownsInput(id) { return captures.has(id); }
export function hasLocalCapture() { return captures.size > 0; }

export async function stopInput(id) {
  const capture = captures.get(id);
  if (!capture) return;
  try { await signal({type:'stop', id, session:studioSession, generation:capture.generation}); }
  finally { if (captures.get(id) === capture) releaseCapture(id); }
}

export async function publishInput(id, stream) {
  if (captures.has(id)) {
    for (const track of stream.getTracks()) track.stop();
    throw Error('Cette source est déjà ouverte dans le Studio.');
  }
  const video = player(), track = stream.getVideoTracks()[0];
  const capture = {video, stream, peers:new Set(), generation:null};
  captures.set(id, capture);
  try {
    if (!track) throw Error('Le périphérique ne fournit aucune piste vidéo.');
    video.srcObject = stream;
    await video.play();
    if (track.readyState === 'ended') throw Error('Le partage vidéo a pris fin.');
    const result = await signal({type:'publish', id, session:studioSession, label:track.label});
    capture.generation = result.generation;
    track.onended = () => stopInput(id).catch(()=>{});
    if (track.readyState === 'ended') await stopInput(id);
  } catch (error) { releaseCapture(id); throw error; }
}

export async function answerOffer({id, generation, ticket, sdp}) {
  const capture = captures.get(id);
  if (!capture || (capture.generation && capture.generation !== generation)) return;
  const peer = new RTCPeerConnection();
  capture.peers.add(peer);
  function close() { clearTimeout(timer); peer.close(); capture.peers.delete(peer); }
  const timer = setTimeout(()=>{if (peer.connectionState !== 'connected') close();}, 12000);
  peer.onconnectionstatechange = () => {
    if (['failed','disconnected','closed'].includes(peer.connectionState)) close();
  };
  try {
    await peer.setRemoteDescription({type:'offer', sdp});
    peer.addTrack(capture.stream.getVideoTracks()[0], capture.stream);
    const answer = await describe(peer, await peer.createAnswer());
    await signal({type:'answer', id, generation, ticket, sdp:answer, session:studioSession});
  } catch { close(); }
}

function dropReceiver(id) {
  const current = receivers.get(id);
  if (!current) return;
  receivers.delete(id);
  clearTimeout(current.retry);
  clearTimeout(current.connectTimer);
  current.abort.abort();
  current.peer.close();
  current.video.srcObject = null;
}

function receive(id) {
  if (captures.has(id) || receivers.has(id) || !available[id]) return;
  const generation = available[id].generation;
  const peer = new RTCPeerConnection(), video = player(), abort = new AbortController();
  const receiver = {peer, video, abort, generation, retry:null};
  receivers.set(id, receiver);
  function retry() {
    if (receivers.get(id) !== receiver || receiver.retry) return;
    video.srcObject = null;
    receiver.retry = setTimeout(()=>{
      dropReceiver(id);
      if (wanted.has(id)) receive(id);
    }, 1200);
  }
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === 'connected') clearTimeout(receiver.connectTimer);
    if (['failed','disconnected'].includes(peer.connectionState)) retry();
  };
  receiver.connectTimer = setTimeout(retry, 10000);
  peer.ontrack = event => {
    video.srcObject = new MediaStream([event.track]);
    video.play().catch(retry);
    event.track.onended = retry;
  };
  (async()=>{
    peer.addTransceiver('video', {direction:'recvonly'});
    const sdp = await describe(peer, await peer.createOffer());
    const result = await signal({type:'offer', id, generation, sdp}, abort.signal);
    await peer.setRemoteDescription({type:'answer', sdp:result.sdp});
  })().catch(retry);
}

export function syncInputs(state, cues) {
  available = state.liveInputs || {};
  wanted = new Set(cues.filter(c=>c.type === 'liveInput').map(c=>c.id));
  for (const [id, capture] of captures) {
    if (capture.generation && capture.generation !== available[id]?.generation) releaseCapture(id);
  }
  for (const [id, receiver] of receivers) {
    if (!wanted.has(id) || available[id]?.generation !== receiver.generation) dropReceiver(id);
  }
  for (const id of wanted) receive(id);
}

export function liveFrame(id) {
  const video = (captures.get(id) || receivers.get(id))?.video;
  const track = video?.srcObject?.getVideoTracks()[0];
  return track?.readyState === 'live' && !track.muted && video.readyState >= 2 && video.videoWidth ? video : null;
}

export async function prepareLiveInput(id) {
  if (!available[id]) throw Error('Connecte une source vidéo dans le Studio.');
  receive(id);
  const deadline = performance.now() + 5000;
  while (!liveFrame(id)) {
    if (!available[id] || performance.now() >= deadline) throw Error('Aucune image reçue de la source vidéo.');
    await new Promise(resolve=>setTimeout(resolve, 60));
  }
}

window.addEventListener('pagehide', ()=>{
  for (const id of captures.keys()) releaseCapture(id);
  for (const id of receivers.keys()) dropReceiver(id);
});
