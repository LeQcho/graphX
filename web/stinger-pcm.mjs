// Short, opt-in sounds are decoded at 48 kHz while the program bus remains closed.
export class StingerPCM {
  constructor() { this.buffers=new Map(); }
  async prepare(key, input) {
    if (this.buffers.has(key)) {
      const loaded=this.buffers.get(key);this.buffers.delete(key);this.buffers.set(key,loaded);return loaded;
    }
    const url=new URL(input,location.href);
    if (url.origin!==location.origin || !/^\/api\/v2\/(assets|playout-proxy)\/[a-f0-9]{64}$/.test(url.pathname)) throw Error('Source sonore inconnue.');
    const task=this.decode(url);
    this.buffers.set(key,task);
    while(this.buffers.size>8)this.buffers.delete(this.buffers.keys().next().value);
    try{return await task;}catch(error){if(this.buffers.get(key)===task)this.buffers.delete(key);throw error;}
  }
  async decode(url) {
    const media=document.createElement('audio');media.muted=true;media.preload='metadata';
    try {
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Durée sonore indisponible.')),6000);
        media.onloadedmetadata=()=>{clearTimeout(timer);resolve();};
        media.onerror=()=>{clearTimeout(timer);reject(Error('Piste de stinger inaccessible.'));};
        media.src=url.href;
      });
      if(!Number.isFinite(media.duration)||media.duration<=0||media.duration>10.1)throw Error('Son de stinger limité à dix secondes.');
    } finally {media.onloadedmetadata=media.onerror=null;media.removeAttribute('src');media.load();}
    const signal=AbortSignal.timeout(15000), res=await fetch(url,{signal});
    const bytes=Number(res.headers.get('Content-Length'));
    if(!res.ok||!Number.isSafeInteger(bytes)||bytes<=0||bytes>64*1024*1024)throw Error('Source de stinger sonore limitée à 64 Mio.');
    const file=await res.arrayBuffer();
    if(file.byteLength!==bytes)throw Error('Source sonore incomplète.');
    const offline=new OfflineAudioContext(2,1,48000);
    let pcm;
    try{pcm=await offline.decodeAudioData(file);}catch{throw Error('Aucune piste sonore décodable dans le stinger.');}
    if(!pcm.length||pcm.duration>10.1||pcm.numberOfChannels>8)throw Error('Piste de stinger sonore hors limites.');
    return pcm;
  }
}
