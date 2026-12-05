import {render,preloadCues,prepareCues,protectCues} from './render.js';
import {syncInputs} from './live-inputs.mjs';
import {subscribeDeck} from './deck-mirror.mjs';
import {createStinger} from './stinger.mjs';
const canvas=document.querySelector('canvas'),params=new URLSearchParams(location.search);let live=[],clockBase=0,clockAt=0,ready=false,lastMessageAt=0;const mode=params.get('mode');
const now=()=>clockBase+performance.now()-clockAt;
const production = params.has('native') && window.graphXProduction;
const stinger = production && createStinger(event=>production.report(event));
let deckCanvas, leaveDeck, deckVisible = false, deckHasPixels = false, waitDeck;
function useDeck(enabled) {
 if (leaveDeck) leaveDeck();
 leaveDeck = null;
 deckCanvas = null;
 deckHasPixels = false;
 if (!enabled) return;
 deckCanvas = document.createElement('canvas');
 deckCanvas.width = 1920;
 deckCanvas.height = 1080;
 const ctx = deckCanvas.getContext('2d');
 leaveDeck = subscribeDeck((bitmap,hasProgram)=>{
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(bitmap, 0, 0);
  // The program surface is opaque across the frame on TAKE, transparent on STOP.
  deckHasPixels = hasProgram;
 });
}
if (production) production.onCommand(message=>{
 if (message.type === 'route') useDeck(message.mode === 'B');
 else if (message.type === 'waitDeck') waitDeck = message;
 else stinger.message(message);
});
function update(state){
 live=state.live;clockBase=state.serverTime;clockAt=performance.now();
 const deck = state.playout;
 // The mirrored program owns its held picture during a new CUE and a refused preparation.
 deckVisible = !!deck?.decoderConnected && deck.state !== 'Idle';
 if (!deckVisible) deckHasPixels = false;
 const active=live.map(i=>i.cue),cues=state.project.cues;
 protectCues(active);
 const upcoming=cues.filter(c=>c.id===state.selectedId||c.id===state.playback.nextId).flatMap(c=>c.type==='scene'?cues.filter(x=>c.sceneCueIds.includes(x.id)):[c]);
 syncInputs(state,[...active,...upcoming]);
 preloadCues([...active.filter(c=>c.type!=='video'),...upcoming.filter(c=>c.type==='video')]);
 ready=true;lastMessageAt=performance.now();
}
window.graphXNative?.onPrepare(cues=>prepareCues(cues));
function connect(){
 const events=new EventSource('/api/events?heartbeat=1');
 events.onmessage=e=>update(JSON.parse(e.data));
 events.addEventListener('heartbeat',()=>{lastMessageAt=performance.now();});
 return events;
}
let events=connect(),lastTick=0;
function frame(time){
 if(ready&&time-lastMessageAt>5000){
  ready=false;live=[];protectCues([]);
  syncInputs({},[]);
  render(canvas,[],now(),{key:mode==='key',fill:mode==='fill'});
  events.close();events=connect();
 }
 if(ready){
  const background = deckVisible && deckHasPixels ? deckCanvas : null;
  render(canvas,live,now(),{key:mode==='key',fill:mode==='fill',background,overlay:stinger?.overlay});
  if(stinger)stinger.painted();
  if(waitDeck && !!background===waitDeck.visible){
   production.report({type:'deckPainted',id:waitDeck.id});waitDeck=null;
  }
 }
 if(ready&&time-lastTick>250){lastTick=time;window.graphXNative?.frameTick();}
 requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
