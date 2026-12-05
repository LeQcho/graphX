import {prepareVideo,releaseVideoPlayers,videoFrame} from './video.mjs';
import {liveFrame,prepareLiveInput} from './live-inputs.mjs';
import {elapsedClock,matchTime} from './timecode.mjs';
// Shared scene renderer: identical geometry in preview and the native 1920×1080 output.
export const WIDTH=1920,HEIGHT=1080;
const images=new Map();const IMAGE_BUDGET=256*1024*1024;let protectedMedia=new Set();
function resource(name){
 if(!images.has(name)){const image=new Image(),entry={image,bytes:0,last:performance.now()};entry.promise=new Promise((resolve,reject)=>{image.onload=()=>{if(image.naturalWidth>8192||image.naturalHeight>8192||image.naturalWidth*image.naturalHeight>33554432){entry.error='Image trop grande.';reject(Error(entry.error));return;}entry.bytes=image.naturalWidth*image.naturalHeight*4;resolve(image);};image.onerror=()=>{entry.error='Image illisible ou absente.';reject(Error(entry.error));};});entry.promise.catch(()=>{});images.set(name,entry);image.src='/media/'+name;}
 const entry=images.get(name);entry.last=performance.now();return entry;
}
function trimCache(keep=new Set()){
 let bytes=[...images.values()].reduce((n,e)=>n+e.bytes,0);
 for(const [name,e]of [...images].sort((a,b)=>a[1].last-b[1].last)){if(bytes<=IMAGE_BUDGET&&images.size<=80)break;if(!keep.has(name)&&!protectedMedia.has(name)){images.delete(name);bytes-=e.bytes;e.image.src='';}}
 return bytes;
}
export function imageAsset(name){if(!name)return null;const e=resource(name);return !e.error&&e.image.complete&&e.image.naturalWidth?e.image:null;}
export function protectCues(cues){protectedMedia=new Set(cues.map(c=>c.media).filter(Boolean));trimCache();}
export async function prepareCues(cues){
 const keep=new Set(cues.map(c=>c.media).filter(Boolean));
 const results=await Promise.all(cues.map(async c=>{
  try{
   if(c.type==='liveInput')await prepareLiveInput(c.id);
   if(c.type==='video')return {id:c.id,state:'ready',videoDurationMs:await prepareVideo(c)};
   if(c.type==='image'&&!c.media)throw Error('Aucune image associée.');
   if(c.media)await resource(c.media).promise;
   return {id:c.id,state:'ready'};
  }catch(e){return {id:c.id,state:'error',message:c.label+' : '+e.message};}
 }));
 const required=[...new Set([...keep,...protectedMedia])].reduce((n,name)=>n+(images.get(name)?.bytes||0),0);
 trimCache(keep);
 if(required>IMAGE_BUDGET){trimCache();return cues.map(c=>({id:c.id,state:'error',message:'Ressources décodées au-delà du budget de 256 Mio. Réduis la résolution des images.'}));}
 return results;
}
export function preloadCues(cues){prepareCues(cues.filter(c=>c.type!=='liveInput')).catch(()=>{});}
export function renderNativeFrame(canvas,image,options={}){const ctx=canvas.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);finishFrame(ctx,canvas,options);}
function finishFrame(ctx,canvas,options){
 if(options.key){const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);for(let i=0;i<pixels.data.length;i+=4){pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=pixels.data[i+3];pixels.data[i+3]=255;}ctx.putImageData(pixels,0,0);}
 if(options.fill){ctx.globalCompositeOperation='destination-over';ctx.fillStyle='#000000';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.globalCompositeOperation='source-over';}
}
function box(c,x,y,w,h,r=0){c.beginPath();c.roundRect(x,y,w,h,r);c.fill();}
function font(c,size,weight=600){c.font=`${weight} ${size}px -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif`;}
function fit(c,text,size,max,weight=600){font(c,size,weight);while(size>16&&c.measureText(text).width>max){size-=2;font(c,size,weight);}return size;}
function label(c,text,x,y,size=24,color='#ffffff',weight=600){font(c,size,weight);c.fillStyle=color;c.fillText(text,x,y);}
function anchor(cue,w,h){let x=112,y=HEIGHT-h-108;const p=cue.position;if(p==='bottom-right')x=WIDTH-w-112;else if(p==='top-left')y=100;else if(p==='top-right'){x=WIDTH-w-112;y=100;}else if(p==='center'){x=(WIDTH-w)/2;y=(HEIGHT-h)/2;}return [x,y];}
const ease=x=>1-Math.pow(1-x,3);
function progress(item,now){const c=item.cue,d=c.animation==='cut'?0:c.transition;const enter=d?Math.min(1,Math.max(0,(now-item.enteredAt)/d)):1;const exit=item.exitingAt?(d?Math.min(1,Math.max(0,(now-item.exitingAt)/d)):1):0;return {alpha:ease(enter)*(1-ease(exit)),move:(1-ease(enter))*50-ease(exit)*35};}
function curveProgress(part,age) {
 if(part.effect==='cut'||part.durationMs===0)return 1;
 const t=Math.max(0,Math.min(1,age/part.durationMs));
 switch(part.curve){
  case 'linear':return t;
  case 'ease-in':return t*t*t;
  case 'ease-in-out':return t<.5?4*t*t*t:1-Math.pow(2-2*t,3)/2;
  default:return ease(t);
 }
}
function customProgress(item,now){
 const {enter,exit}=item.cue.motion;
 const incoming=curveProgress(enter,now-item.enteredAt),outgoing=item.exitingAt==null?0:curveProgress(exit,now-item.exitingAt);
 return {alpha:incoming*(1-outgoing),move:(enter.effect==='slide'?(1-incoming)*50:0)-(exit.effect==='slide'?outgoing*35:0)};
}
function goalBanner(ctx,item,now){
 const goal=item.goal;
 if(!goal||item.exitingAt)return;
 const age=Math.max(0,now-goal.at),duration=1800;
 if(age>=duration)return;
 const {cue}=item;
 const entry=ease(Math.min(1,age/210)),exit=Math.min(1,(duration-age)/270);
 const y=cue.position.startsWith('bottom')?-86:126;
 ctx.save();
 ctx.globalAlpha*=entry*exit;
 ctx.translate(0,y+24*(1-entry)*(y<0?1:-1));
 ctx.fillStyle=cue.background;box(ctx,0,0,850,74,6);
 ctx.fillStyle=cue.accent;box(ctx,0,0,190,74,6);
 ctx.textAlign='center';label(ctx,'BUT !',95,51,42,cue.background,800);
 ctx.save();
 ctx.beginPath();ctx.rect(190,0,660,74);ctx.clip();
 ctx.fillStyle=cue.accent;ctx.globalAlpha*=.15;
 ctx.translate(160+ease(Math.min(1,age/490))*730,0);
 ctx.transform(1,0,-.55,1,0,0);
 box(ctx,0,0,116,74);
 ctx.restore();
 ctx.fillStyle=cue.textColor;fit(ctx,goal.team,39,604,750);ctx.fillText(goal.team,520,51,604);
 ctx.restore();
}
function graphic(ctx,item,now,preview){
 const c=item.cue,accent=c.accent,bg=c.background,white=c.textColor;const p=preview?{alpha:1,move:0}:c.motion?customProgress(item,now):progress(item,now);if(p.alpha<=0)return;
 ctx.save();ctx.globalAlpha=p.alpha*c.opacity;ctx.translate(c.x||0,c.y||0);if(c.motion||c.animation==='slide')ctx.translate(p.move,0);
 // Zoom around the frame center for full-frame PNGs, and around each graphic's anchor for template graphics.
 if(c.type==='video'||c.type==='liveInput'){
  const video=c.type==='liveInput'?liveFrame(c.id):videoFrame(item,now,preview);
  if(video){const ratio=Math.min(WIDTH/video.videoWidth,HEIGHT/video.videoHeight)*c.scale,w=video.videoWidth*ratio,h=video.videoHeight*ratio;const [x,y]=anchor(c,w,h);ctx.drawImage(video,x,y,w,h);}
  ctx.restore();return;
 }
 if(c.type==='image'){
  const img=imageAsset(c.media);if(img){const ratio=Math.min(WIDTH/img.naturalWidth,HEIGHT/img.naturalHeight,1)*c.scale;const w=img.naturalWidth*ratio,h=img.naturalHeight*ratio;let [x,y]=anchor(c,w,h);if(c.position==='center'){x=(WIDTH-w)/2;y=(HEIGHT-h)/2;}ctx.drawImage(img,x,y,w,h);}ctx.restore();return;
 }
 function local(w,h){const [x,y]=anchor(c,w*c.scale,h*c.scale);ctx.translate(x,y);ctx.scale(c.scale,c.scale);}
 if(c.type==='lowerthird'){
  font(ctx,64,650);const w=Math.min(1320,Math.max(580,ctx.measureText(c.title).width+100));local(w,170);
  ctx.shadowColor='#00000055';ctx.shadowBlur=30;ctx.shadowOffsetY=12;ctx.fillStyle=bg;box(ctx,0,0,w,170,4);ctx.shadowColor='transparent';ctx.fillStyle=accent;box(ctx,0,0,8,170,0);
  ctx.fillStyle=white;fit(ctx,c.title,64,w-105,650);ctx.fillText(c.title,46,83);label(ctx,c.subtitle,48,132,25,accent,550);
 }else if(c.type==='title'){
  local(1530,330);ctx.fillStyle=accent;box(ctx,0,0,78,5);label(ctx,c.subtitle,0,62,27,accent,650);ctx.fillStyle=white;fit(ctx,c.title,122,1500,700);ctx.fillText(c.title,0,218);
  ctx.globalAlpha*=.65;ctx.fillStyle=white;box(ctx,0,272,1480,1);
 }else if(c.type==='logo'){
  const img=imageAsset(c.media);const w=280,h=120;local(w,h);
  if(img){const ratio=Math.min(w/img.naturalWidth,h/img.naturalHeight);ctx.drawImage(img,(w-img.naturalWidth*ratio)/2,0,img.naturalWidth*ratio,img.naturalHeight*ratio);}else{ctx.textAlign='right';label(ctx,c.title,w,62,65,white,750);label(ctx,c.subtitle,w,100,19,accent,700);ctx.fillStyle=accent;ctx.beginPath();ctx.arc(w-ctx.measureText(c.subtitle).width-17,93,5,0,Math.PI*2);ctx.fill();}
 }else if(c.type==='ticker'){
  const y=c.position.startsWith('top')?0:HEIGHT-92;ctx.translate(0,y);ctx.fillStyle=bg;box(ctx,0,0,WIDTH,92);ctx.fillStyle=accent;box(ctx,0,0,185,92);label(ctx,'LE FIL',38,59,28,bg,750);
  ctx.save();ctx.beginPath();ctx.rect(200,0,1720,92);ctx.clip();font(ctx,35,550);const content=c.title+'     /     ';const textW=ctx.measureText(content).width;const offset=preview?0:((now-item.enteredAt)/1000*105)%(textW||1);ctx.fillStyle=white;for(let x=222-offset;x<2200;x+=textW||2000)ctx.fillText(content,x,59);ctx.restore();
 }else if(c.type==='timer'){
  local(680,280);ctx.fillStyle=bg;box(ctx,0,0,680,280,8);ctx.fillStyle=accent;box(ctx,0,0,680,6);label(ctx,c.title,42,62,28,white,550);
  const remaining=preview?c.timerSeconds:Math.max(0,Math.ceil((item.timerEndAt-(item.timerPausedAt||now))/1000));const h=Math.floor(remaining/3600),m=Math.floor(remaining%3600/60),s=remaining%60;const text=(h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
  ctx.font=`600 ${h?105:140}px "SFMono-Regular", Menlo, monospace`;ctx.fillStyle=accent;ctx.fillText(text,38,222);
 }else if(c.type==='stopwatch'){
  local(248,114);
  ctx.fillStyle=bg;box(ctx,0,0,248,114,6);
  ctx.fillStyle=accent;box(ctx,0,0,6,114);
  ctx.textAlign='center';fit(ctx,c.title,22,212);ctx.fillText(c.title,124,35,212);
  const time=matchTime(preview?(c.stopwatchSeconds||0)*1000:elapsedClock(item,now));
  ctx.fillStyle=white;ctx.font='650 49px monospace';ctx.fillText(time,124,91,212);
 }else if(c.type==='score'){
  local(850,114);ctx.fillStyle=bg;box(ctx,0,0,850,114,6);
  ctx.fillStyle=accent;box(ctx,335,0,180,114);ctx.textAlign='center';
  const hasPlayers=Boolean(c.playersHome||c.playersAway);
  for(const [team,players,x] of [[c.title,c.playersHome,167],[c.subtitle,c.playersAway,682]]){
   ctx.fillStyle=white;fit(ctx,team,31,300,650);ctx.fillText(team,x,hasPlayers?54:70,300);
   if(players){fit(ctx,players,23,300,500);ctx.fillText(players,x,89,300);}
  }
  const score=`${c.scoreHome} : ${c.scoreAway}`;
  ctx.fillStyle=bg;fit(ctx,score,47,158,750);ctx.fillText(score,425,75,158);
  if(!preview)goalBanner(ctx,item,now);
 }else if(c.type==='fullscreen'){
  ctx.fillStyle=bg;ctx.fillRect(0,0,WIDTH,HEIGHT);ctx.save();ctx.globalAlpha*=.12;ctx.strokeStyle=accent;ctx.lineWidth=1;for(let x=-600;x<2300;x+=120){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+550,HEIGHT);ctx.stroke();}ctx.restore();
  ctx.fillStyle=accent;box(ctx,112,110,64,6);label(ctx,'graphX  /  LIVE PRODUCTION',112,164,21,accent,650);ctx.fillStyle=white;fit(ctx,c.title,148,1690,700);ctx.fillText(c.title,108,585);label(ctx,c.subtitle,116,665,36,white,450);label(ctx,'RESTEZ AVEC NOUS',116,975,22,accent,650);
 }
 ctx.restore();
}
let dissolveLayer, dissolveMix;
function drawItem(ctx,item,now,preview){
 const update=item.graphicUpdate;
 if(preview || !update || now>=update.at+update.durationMs){graphic(ctx,item,now,preview);return;}
 const width=ctx.canvas.width,height=ctx.canvas.height;
 if(dissolveLayer?.width!==width || dissolveLayer.height!==height){
  const canvas=()=>{if(typeof OffscreenCanvas!=='undefined')return new OffscreenCanvas(width,height);const layer=document.createElement('canvas');layer.width=width;layer.height=height;return layer;};
  dissolveLayer=canvas();dissolveMix=canvas();
 }
 const t=Math.max(0,(now-update.at)/update.durationMs),layer=dissolveLayer.getContext('2d'),mix=dissolveMix.getContext('2d');
 mix.clearRect(0,0,width,height);mix.globalCompositeOperation='lighter';
 const draw=(cue,weight)=>{
  if(!weight)return;
  layer.setTransform(width/WIDTH,0,0,height/HEIGHT,0,0);layer.clearRect(0,0,WIDTH,HEIGHT);
  graphic(layer,{...item,cue},now,false);
  mix.globalAlpha=weight;mix.drawImage(dissolveLayer,0,0);
 };
 for(const from of update.from)draw(from.cue,from.weight*(1-t));
 draw(item.cue,t);
 // Add weighted premultiplied layers, then composite once over the other program graphics.
 ctx.drawImage(dissolveMix,0,0,WIDTH,HEIGHT);
}
export function render(canvas,items,now=Date.now(),options={}){
 const ctx=canvas.getContext('2d',{willReadFrequently:options.key===true});ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.setTransform(canvas.width/WIDTH,0,0,canvas.height/HEIGHT,0,0);
 if(!options.preview)releaseVideoPlayers(items);
 if(options.background)ctx.drawImage(options.background,0,0,WIDTH,HEIGHT);
 const sorted=[...items].sort((a,b)=>a.cue.layer-b.cue.layer||a.enteredAt-b.enteredAt);for(const item of sorted)if(!item.hiddenForClip)drawItem(ctx,item,now,options.preview);
 if(options.overlay)ctx.drawImage(options.overlay,0,0,WIDTH,HEIGHT);
 ctx.setTransform(1,0,0,1,0,0);
 finishFrame(ctx,canvas,options);
}
export function previewItem(cue){return {key:'preview',cue,enteredAt:0,exitingAt:null,timerEndAt:Date.now()+cue.timerSeconds*1000,timerPausedAt:null};}
