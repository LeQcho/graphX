import { createSequenceCache, sampleAt } from './stinger-sequence.mjs';

// The CUT gate reads the complete retained 1080p surface after composition, including the borders.
export function createStinger(report) {
  const prepareSequence = createSequenceCache();
  let job = null;
  function cancel() {
    const old = job;
    job = null;
    if (!old) return;
    old.abort.abort();
    if (old.raf) cancelAnimationFrame(old.raf);
    if (old.video) {
      old.video.pause();
      old.video.removeAttribute('src');
      old.video.load();
      old.video.remove();
    }
  }
  function finish(type, message = '') {
    if (!job) return;
    const id = job.id;
    cancel();
    report({id, type, message});
  }
  function draw(active, image, width, height) {
    const { ctx, surface } = active;
    const scale = Math.min(surface.width / width, surface.height / height);
    const w = Math.round(width * scale), h = Math.round(height * scale);
    ctx.clearRect(0, 0, surface.width, surface.height);
    ctx.drawImage(image, (surface.width - w) / 2, (surface.height - h) / 2, w, h);
    active.visible = true;
  }
  function sound(active,phase,ptsMs) {
    if(!active.sound || active.soundPhase===phase)return;
    active.soundPhase=phase;
    report({id:active.id,type:'sound',phase,ptsMs:Math.max(0,ptsMs)});
  }
  function cover(active, pts) {
    const {ctx, surface} = active;
    const bytes = ctx.getImageData(0, 0, surface.width, surface.height).data;
    for (let i = 3; i < bytes.length; i += 4) {
      if (bytes[i] !== 255) { finish('error', 'Le stinger ne couvre pas tous les pixels au point de coupe.'); return; }
    }
    // The DeckLink pipe is BGRA. At full opacity the sRGB bytes need no premultiplication.
    for(let i=0;i<bytes.length;i+=4){const red=bytes[i];bytes[i]=bytes[i+2];bytes[i+2]=red;}
    active.hash=crypto.subtle.digest('SHA-256',bytes).then(value=>Array.from(new Uint8Array(value),x=>x.toString(16).padStart(2,'0')).join(''));
    sound(active,'Held',pts);
    active.held = true;
    active.ptsMs = Math.round(pts);
  }
  async function playSequence(active, {url,cutMs,startMs=0,endMs=null}) {
    const seq = await prepareSequence(url);
    if (job !== active) return;
    const out=endMs ?? seq.durationMs;
    if (startMs>cutMs || cutMs>=out || out>seq.durationMs) throw Error('Points IN, CUT et OUT incompatibles avec la durée du stinger ProRes.');
    let start = performance.now(), base = startMs, last = -1;
    function paint(now) {
      if (job !== active) return;
      const elapsed = Math.max(0, now - start + base);
      const reached = !active.continued && elapsed >= cutMs;
      if (!reached && elapsed >= out) { finish('ended'); return; }
      // Even if a presentation tick is delayed, select the exact covering sample for the requested CUT.
      const index = sampleAt(seq.pts, reached ? cutMs : elapsed);
      if (index !== last) { draw(active,seq.images[index],seq.width,seq.height); last = index; }
      if (!active.soundPhase) sound(active,'Playing',elapsed);
      if (reached) { cover(active,seq.pts[index]); return; }
      active.raf = requestAnimationFrame(paint);
    }
    active.resume = () => {
      if (!active.held || active.continued) return;
      active.continued = true;
      base = cutMs;
      sound(active,'Playing',base);
      start = performance.now();
      active.raf = requestAnimationFrame(paint);
    };
    paint(start);
  }
  async function playVideo(active, {url,cutMs,startMs=0,endMs=null}) {
    const video = active.video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = 'position:fixed;left:-4px;top:-4px;width:2px;height:2px;pointer-events:none';
    document.body.append(video);
    video.onerror = () => { if (job === active) finish('error', 'Décodage du stinger impossible.'); };
    video.onended = () => {
      if (job === active) finish(active.continued ? 'ended' : 'error', 'Point opaque du stinger non atteint.');
    };
    function frame(_, meta) {
      if (job !== active) return;
      if (endMs!==null && meta.mediaTime*1000>=endMs) {
        finish(active.continued?'ended':'error','Point de coupe non atteint avant OUT.');
        return;
      }
      draw(active,video,video.videoWidth,video.videoHeight);
      if (!active.soundPhase) sound(active,'Playing',meta.mediaTime*1000);
      if (!active.continued && meta.mediaTime * 1000 + .01 >= cutMs) {
        video.pause();
        cover(active,meta.mediaTime * 1000);
      } else video.requestVideoFrameCallback(frame);
    }
    active.resume = async () => {
      if (!active.held || active.continued) return;
      active.continued = true;
      video.requestVideoFrameCallback(frame);
      sound(active,'Playing',video.currentTime*1000);
      try { await video.play(); } catch (e) { if (job === active) finish('error', e.message); }
    };
    function waitFor(name) {
      return new Promise((resolve,reject)=>{
        const signal=active.abort.signal;
        const clean=()=>{clearTimeout(timer);video.removeEventListener(name,done);video.removeEventListener('error',failed);signal.removeEventListener('abort',failed);};
        const done=()=>{clean();resolve();},failed=()=>{clean();reject(Error('Préparation du stinger interrompue.'));};
        const timer=setTimeout(failed,8000);
        video.addEventListener(name,done);video.addEventListener('error',failed);signal.addEventListener('abort',failed,{once:true});
      });
    }
    const loaded=waitFor('loadedmetadata');
    video.src = url;
    await loaded;
    const duration=video.duration*1000;
    if (startMs>cutMs || cutMs>=(endMs??duration) || endMs!==null && endMs>duration+1) throw Error('Points IN, CUT et OUT incompatibles avec la durée du stinger.');
    if (startMs>0) { const sought=waitFor('seeked');video.currentTime=startMs/1000;await sought; }
    if (job!==active) return;
    video.requestVideoFrameCallback(frame);
    await video.play();
  }
  async function begin(message) {
    cancel();
    const surface = document.createElement('canvas');
    surface.width = 1920;
    surface.height = 1080;
    const ctx = surface.getContext('2d', {willReadFrequently:true});
    const active = job = {id:message.id, surface, ctx, abort:new AbortController(),sound:!!message.sound, visible:false, held:false, continued:false};
    try {
      if (message.sequence) await playSequence(active,message);
      else await playVideo(active,message);
    } catch (error) { if (job === active) finish('error',error.message); }
  }
  return {
    message(m) {
      if (m.type === 'primeStinger') {
        prepareSequence(m.url).then(()=>report({id:m.id,type:'stingerReady'}),error=>report({id:m.id,type:'error',message:error.message}));
        return;
      }
      if (m.type === 'stinger') void begin(m);
      if (m.id !== job?.id) return;
      if (m.type === 'resume') void job.resume?.();
      if (m.type === 'abort') cancel();
    },
    get overlay() { return job?.visible ? job.surface : null; },
    painted() {
      if (!job?.held || job.reported) return;
      job.reported = true;
      const covered=job;
      covered.hash.then(hash=>{if(job===covered)report({type:'covered',id:covered.id,ptsMs:covered.ptsMs,hash});})
        .catch(()=>{if(job===covered)finish('error','Empreinte de couverture indisponible.');});
    }
  };
}
