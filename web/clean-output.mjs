import {subscribeDeck} from './deck-mirror.mjs';
const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d', {alpha:false});
let connected=false;
function black(){ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);}
const events=new EventSource('/api/v2/events');
events.onmessage=event=>{
  const state=JSON.parse(event.data);
  const released=!state.protectedEnd && (state.state==='Idle' || state.state==='Ended' && !state.hold);
  connected=state.decoderConnected && !released && !['Idle','Error'].includes(state.state);
  if(state.decoderConnected && released)black();
};
events.onerror=()=>{connected=false;};
const close = subscribeDeck((bitmap,hasProgram) => {
  if(!connected || !hasProgram)return;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
});
window.addEventListener('pagehide',()=>{events.close();close();},{once:true});
