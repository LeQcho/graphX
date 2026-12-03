const seconds = new Intl.NumberFormat('fr-FR',{minimumFractionDigits:3,maximumFractionDigits:3});
const timeLabel = value=>seconds.format(value)+' s';
const limit = (n,min,max)=>Math.max(min,Math.min(n,max));

export function trimPoints(saved,duration){
 const length=Math.max(1,Math.ceil(duration*1000));
 const start=Number.isFinite(saved?.inMs)?limit(Math.round(saved.inMs),0,length-1):0;
 const end=Number.isFinite(saved?.outMs)?limit(Math.round(saved.outMs),start+1,length):length;
 return {inMs:start,outMs:end};
}

export function playbackRange(points,duration){
 const offset=points.inMs/1000;
 return {offset,duration:Math.min(points.outMs/1000,duration)-offset};
}

function drawWaveform(canvas,buffer){
 const {width,height}=canvas,ctx=canvas.getContext('2d'),middle=height/2;
 const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
 ctx.clearRect(0,0,width,height);
 ctx.fillStyle='#344b46';
 ctx.fillRect(0,middle,width,1);
 ctx.fillStyle='#8dc6b5';
 for(let x=0;x<width;x++){
  const from=Math.floor(x*buffer.length/width);
  const to=Math.max(from+1,Math.floor((x+1)*buffer.length/width));
  let min=0,max=0;
  for(const channel of channels){
   for(let i=from;i<to;i++){
    min=Math.min(min,channel[i]);
    max=Math.max(max,channel[i]);
   }
  }
  ctx.fillRect(x,middle-max*middle,1,Math.max(1,(max-min)*middle));
 }
}

export function setupAudioTrim(container,label,onInput,onSave){
 container.append(document.querySelector('#audio-trim-editor').content.cloneNode(true));
 const waveform=container.querySelector('[data-waveform]'),canvas=waveform.querySelector('canvas');
 const marks=Object.fromEntries(['in','out'].map(side=>[side,waveform.querySelector(`[data-mark="${side}"]`)]));
 const times=Object.fromEntries(['in','out'].map(side=>[side,container.querySelector(`[data-mark-time="${side}"]`)]));
 const selection=container.querySelector('[data-trim-duration]');
 let total=0,length=0,points;
 function paint(){
  const {offset,duration}=playbackRange(points,total);
  for(const [side,ms] of [['in',points.inMs],['out',points.outMs]]){
   marks[side].value=ms;
   const text=timeLabel(Math.min(total,ms/1000));
   times[side].value=text;
   marks[side].setAttribute('aria-valuetext',text);
  }
  waveform.style.setProperty('--start',points.inMs/length*100+'%');
  waveform.style.setProperty('--end',points.outMs/length*100+'%');
  selection.textContent=timeLabel(duration)+' sur '+timeLabel(total);
 }
 for(const [side,marker] of Object.entries(marks)){
  marker.setAttribute('aria-label',label+' · '+(side==='in'?'début IN':'fin OUT'));
  marker.oninput=()=>{
   const value=Number(marker.value);
   points=side==='in'?{...points,inMs:Math.min(value,points.outMs-1)}
    :{...points,outMs:Math.max(value,points.inMs+1)};
   onInput(points);
   paint();
  };
  marker.onchange=()=>onSave(points);
 }
 return (buffer,saved)=>{
  total=buffer.duration;
  length=trimPoints(null,total).outMs;
  points=trimPoints(saved,total);
  for(const marker of Object.values(marks)){marker.max=length;marker.disabled=false;}
  drawWaveform(canvas,buffer);
  paint();
 };
}
