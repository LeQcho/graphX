'use strict';
const {spawn,execFile}=require('node:child_process');
const {createHash}=require('node:crypto');
class NativeOutput{
 constructor(binary,onStatus){this.binary=binary;this.onStatus=onStatus;this.child=null;this.pending=false;this.stats={};this.skipped=0;this.pcmSkipped=0;this.running=false;this.lastStatsAt=0;this.lastProgressAt=0;this.badFramesUntil=0;this.healthError='';this.pixelFormat='';this.role='graphics';this.marker=null;this.tag=0;}
 scan(){return new Promise(resolve=>execFile(this.binary,['--list'],{timeout:10000},(e,out)=>{if(e){resolve({driver:false,devices:[],message:e.message});return;}try{resolve(JSON.parse(out.trim()));}catch{resolve({driver:false,devices:[],message:'Réponse du pilote illisible.'});}}));}
 checkHealth(now=performance.now()){
  if(!this.running)return;
  const error=now-this.lastStatsAt>3500?'Le moteur Blackmagic ne transmet plus de compteurs.':
    now-this.lastProgressAt>3500?'Le compteur d’images vidéo ne progresse plus.':
    now<this.badFramesUntil?'La sortie a signalé un retard, une perte ou une erreur de planification.':'';
  if(error===this.healthError)return;
  this.healthError=error;
  if(error)this.cancelMarker();
  this.publishStats();
 }
 publishStats(){
  this.onStatus({running:this.running,starting:false,message:this.healthError||((this.role==='clean'?'Sortie vidéo propre active':'Key + Fill actif')+(this.pixelFormat?' · '+this.pixelFormat:'')),error:!!this.healthError,stats:{...this.stats,transferSkipped:this.skipped,pcmTransferSkipped:this.pcmSkipped}});
 }
 updateCounters(event,now=performance.now()){
  this.lastStatsAt=now;
  if(event.completed>(this.stats.completed||0))this.lastProgressAt=now;
  if(['late','dropped','errors','audioDropped'].some(k=>event[k]>(this.stats[k]||0)))this.badFramesUntil=now+3500;
  const previous=this.healthError;
  this.stats=event;this.checkHealth(now);
  if(previous===this.healthError)this.publishStats();
 }
 start(settings){if(this.child)throw new Error('La sortie est déjà démarrée.');if(!settings.deviceId)throw new Error('Choisis un périphérique Blackmagic.');
  this.stats={};this.skipped=0;this.pcmSkipped=0;this.badFramesUntil=0;this.pending=false;this.healthError='';this.pixelFormat='';this.onStatus({running:false,starting:true,message:'Ouverture du périphérique Blackmagic…',stats:{}});
  this.role=settings.role==='clean'?'clean':'graphics';
  const embedded=this.role==='clean'&&settings.embedded===true;
  const args=['--device',settings.deviceId,'--fps',String(settings.fps),'--alpha',settings.alpha||'premultiplied','--level-a',String(settings.levelA),'--role',this.role,'--tagged','true','--embedded',String(embedded)];
  const child=spawn(this.binary,args,{stdio:embedded?['pipe','pipe','pipe','pipe']:['pipe','pipe','pipe']});
  if(embedded)child.stdio[3].on('error',()=>{});
  this.child=child;let buffer='',lastError='';const startupTimeout=setTimeout(()=>{lastError='Le pilote n’a pas confirmé le démarrage dans les 12 secondes.';child.kill('SIGTERM');},12000);
  child.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);try{const event=JSON.parse(line);if(event.event==='started'){
   clearTimeout(startupTimeout);this.pixelFormat=event.pixelFormat||'';this.running=true;this.lastStatsAt=this.lastProgressAt=performance.now();this.publishStats();
  }else if(event.event==='presented' && this.running && this.marker?.id===event.tag && Number.isSafeInteger(event.hardwareTimeUs) && event.hardwareTimeUs>0){
   this.marker.finish(null,event);
  }else if(event.event==='stats'&&this.running){
   this.updateCounters(event);
  }else if(event.event==='error'){lastError=event.message;this.running=false;this.onStatus({running:false,starting:false,message:lastError,error:true,stats:this.stats});}else if(event.event==='warning'){this.onStatus({running:this.running,starting:!this.running,message:event.message,warning:true,stats:this.stats});}}catch{}}});
  child.stderr.on('data',()=>{});child.stdin.on('error',()=>{this.pending=false;});
  child.on('error',e=>{lastError=e.message;this.onStatus({running:false,starting:false,error:true,message:e.message,stats:this.stats});});
  child.on('close',code=>{clearTimeout(startupTimeout);if(this.child===child){this.cancelMarker();this.child=null;this.running=false;this.pending=false;this.onStatus({running:false,starting:false,error:!!lastError||code!==0,message:lastError||(code?'Le moteur de sortie s’est arrêté.':'Sortie vidéo arrêtée'),stats:this.stats});}});
 }
 frame(bytes){if(!this.child||!this.running||this.child.stdin.destroyed)return;if(bytes.length!==1920*1080*4)return;if(this.pending){this.skipped++;return;}this.pending=true;
  const header=Buffer.alloc(4),marker=this.marker;
  if(marker && createHash('sha256').update(bytes).digest('hex')===marker.hash)header.writeUInt32LE(marker.id);
  this.child.stdin.cork();this.child.stdin.write(header);this.child.stdin.write(bytes,()=>{this.pending=false;});this.child.stdin.uncork();}
 cancelMarker(){this.marker?.finish(Error('Attente de présentation annulée.'));}
 waitForPixels(hash,timeoutMs=1500){
  if(this.healthError)return Promise.reject(Error(this.healthError));
  if(!this.running||this.marker||!/^([0-9a-f]{64})$/.test(hash))return Promise.reject(Error('Sortie occupée ou image de couverture inconnue.'));
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>marker.finish(Error('Aucune confirmation matérielle pour cette image.')),timeoutMs);
   const marker=this.marker={hash,id:this.tag=(this.tag+1)>>>0||1,finish:(error,presentation)=>{
    clearTimeout(timer);if(this.marker===marker)this.marker=null;if(error)reject(error);else resolve(presentation);
   }};
  });
 }
 pcm(bytes){
  const pipe=this.child?.stdio[3];
  if(!this.running||!pipe?.writable||pipe.destroyed||bytes.byteLength>16384||bytes.byteLength%4)return false;
  if(bytes.byteLength && pipe.writableLength>48000/10*4){this.pcmSkipped+=bytes.byteLength/4;this.badFramesUntil=performance.now()+3500;return false;}
  const packet=Buffer.allocUnsafe(bytes.byteLength+4);
  packet.writeUInt32LE(bytes.byteLength/4);
  Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength).copy(packet,4);
  pipe.write(packet);return true;
 }
 async stop(){this.cancelMarker();const child=this.child;if(!child)return;this.running=false;await new Promise(resolve=>{const timeout=setTimeout(()=>{child.kill('SIGTERM');resolve();},3500);child.once('close',()=>{clearTimeout(timeout);resolve();});child.stdio[3]?.end();child.stdin.end();});}
}
module.exports={NativeOutput};
