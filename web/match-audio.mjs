import {playbackRange,setupAudioTrim,trimPoints} from './audio-trim.mjs';

const builtIn = {goal:'/son-but.wav',buzzer:'/buzzer.wav'};

export function audibleRange(buffer){
 const {length,sampleRate,numberOfChannels}=buffer;
 const channels=Array.from({length:numberOfChannels},(_,i)=>buffer.getChannelData(i));
 let peak=0;
 for(const channel of channels){
  for(let i=0;i<length;i++)peak=Math.max(peak,Math.abs(channel[i]));
 }
 // Ignore very low background noise and keep a short margin around attacks and tails.
 const threshold=Math.max(0.000316,peak*0.01);
 if(peak<threshold)return null;
 let first=length,last=-1;
 for(const channel of channels){
  for(let i=0;i<first;i++){if(Math.abs(channel[i])>=threshold){first=i;break;}}
  for(let i=length-1;i>last;i--){if(Math.abs(channel[i])>=threshold){last=i;break;}}
 }
 const start=Math.max(0,first-Math.ceil(sampleRate*0.01));
 const end=Math.min(length,last+1+Math.ceil(sampleRate*0.03));
 return {offset:start/sampleRate,duration:(end-start)/sampleRate};
}

function soundFiles(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('graphx-match-audio',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('sounds');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}

export function setupMatchAudio(panel,report){
 const toggle=panel.querySelector('[data-audio-toggle]'),status=panel.querySelector('[data-audio-status]');
 const tracks=new Map(),voices=new Map();
 let context,database,active=false,releaseLock,seen;
 async function storage(mode,key,...value){
  database??=soundFiles();
  const db=await database;
  return new Promise((resolve,reject)=>{
   const transaction=db.transaction('sounds',mode),store=transaction.objectStore('sounds');
   const request=mode==='readonly'?store.get(key):value.length?store.put(value[0],key):store.delete(key);
   transaction.oncomplete=()=>resolve(request.result);
   transaction.onabort=transaction.onerror=()=>reject(transaction.error);
  });
 }
 const audio=()=>context??=new AudioContext();
 const decode=async file=>audio().decodeAudioData(file instanceof Blob?await file.arrayBuffer():file);
 function play(key){
  const {buffer,points}=tracks.get(key);
  if(!buffer||context.state!=='running')return;
  voices.get(key)?.stop();
  const source=context.createBufferSource();
  source.buffer=buffer;
  source.connect(context.destination);
  voices.set(key,source);
  source.onended=()=>{source.disconnect();if(voices.get(key)===source)voices.delete(key);};
  const {offset,duration}=playbackRange(points,buffer.duration);
  source.start(0,offset,duration);
 }
 for(const row of panel.querySelectorAll('[data-sound]')){
  const key=row.dataset.sound,name=row.querySelector('[data-sound-name]'),input=row.querySelector('input[type=file]');
  const picker=row.querySelector('[data-sound-file]'),reset=row.querySelector('[data-sound-reset]');
  let pending,changing=false;
  const track={prepare,buffer:null,file:null,points:null};
  tracks.set(key,track);
  const showTrim=setupAudioTrim(row.querySelector('[data-trim-editor]'),row.querySelector('strong').textContent,
   points=>{track.points=points;},
   points=>{
    if(changing)return;
    storage('readwrite',key,{file:track.file,points})
     .catch(()=>report('Le navigateur n’a pas enregistré les points IN et OUT.'));
   });
  function use(file,buffer,points){
   track.file=file;
   track.buffer=buffer;
   track.points=trimPoints(points,buffer.duration);
   name.textContent=file?.name||'Son d’origine';
   showTrim(buffer,track.points);
  }
  async function soundBuffer(file){
   if(file)return decode(file);
   const response=await fetch(builtIn[key]);
   if(!response.ok)throw Error('Le son d’origine est introuvable.');
   return decode(await response.arrayBuffer());
  }
  async function load(){
   const stored=await storage('readonly',key);
   const file=stored instanceof Blob?stored:stored?.file;
   const buffer=await soundBuffer(file);
   let points=stored?.points;
   // Convert the previous automatic trim setting into editable points.
   if((!stored||stored instanceof Blob)&&await storage('readonly',key+'-trim')){
    const range=audibleRange(buffer);
    if(range)points={inMs:Math.floor(range.offset*1000),outMs:Math.ceil((range.offset+range.duration)*1000)};
   }
   use(file,buffer,points);
  }
  function prepare(){
   if(!track.buffer)pending??=load().finally(()=>{pending=null;});
   return pending;
  }
  picker.onclick=()=>input.click();
  async function changeSound(file){
   if(file&&(!/\.(wav|mp3)$/i.test(file.name)||file.size>20*1024*1024))throw Error('Choisis un WAV ou un MP3 de 20 Mio maximum.');
   changing=picker.disabled=reset.disabled=true;
   try{
    await pending?.catch(()=>{});
    const buffer=await soundBuffer(file).catch(()=>{throw Error('Le navigateur ne peut pas lire ce fichier audio.');});
    const points=trimPoints(null,buffer.duration);
    await storage('readwrite',key,{file,points});
    use(file,buffer,points);
   }finally{
    changing=picker.disabled=reset.disabled=false;
   }
  }
  input.onchange=async()=>{
   const file=input.files[0];input.value='';
   if(!file)return;
   try{await changeSound(file);}catch(error){report(error.message);}
  };
  reset.onclick=()=>changeSound(null).catch(error=>report(error.message));
  row.querySelector('[data-sound-test]').onclick=async()=>{
   try{
    await audio().resume();
    await prepare();
    play(key);
   }catch(error){report(error.message);}
  };
 }
 panel.addEventListener('toggle',()=>{
  if(panel.open)Promise.all([...tracks.values()].map(track=>track.prepare())).catch(error=>report(error.message));
 });
 function display(){
  toggle.textContent=active?'Désactiver le son':'Activer le son sur ce poste';
  status.textContent=active?'Actif sur ce poste':'Désactivé';
 }
 toggle.onclick=async()=>{
  if(active){active=false;releaseLock?.();display();return;}
  toggle.disabled=true;
  try{
   await audio().resume();
   await Promise.all([...tracks.values()].map(track=>track.prepare()));
   if(navigator.locks){
    await new Promise((resolve,reject)=>{
     navigator.locks.request('graphx-match-audio',{ifAvailable:true},lock=>{
      if(!lock){reject(Error('Le son est déjà actif dans un autre onglet graphX.'));return;}
      const held=new Promise(release=>{releaseLock=release;});
      resolve();
      return held;
     }).catch(reject);
    });
   }
   active=true;
  }catch(error){report(error.message);}
  finally{toggle.disabled=false;display();}
 };
 function update({live,serverTime}){
  const current=new Set();
  for(const {goal,timerBuzzer,exitingAt} of live){
   if(exitingAt)continue;
   for(const [key,event] of [['goal',goal],['buzzer',timerBuzzer]]){
    if(!event)continue;
    current.add(event.id);
    if(active&&seen&&!seen.has(event.id)&&serverTime-event.at<500)play(key);
   }
  }
  seen=current;
 }
 return {update, get active(){return active;}};
}
