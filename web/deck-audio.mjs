import { planClipFade } from './clip-fades.mjs';

// A media element stays muted until its explicitly selected, generation-bound route is ready.
const METER_BUS = 'graphx:meter';
const EMBEDDED = 'graphx:embedded';
const sinkless = deviceId => deviceId === METER_BUS || deviceId === EMBEDDED || !deviceId;

// Every unused destination channel receives silence. Splitter and merger use discrete indexes.
export function connectStereoPair(context, mix, channels, pair) {
  if (!Number.isInteger(channels) || channels < 2 || channels > 32 || !Number.isInteger(pair) || pair < 1 || pair * 2 > channels) {
    throw Error('Paire stéréo indisponible sur cette sortie.');
  }
  const split = context.createChannelSplitter(2);
  const merge = context.createChannelMerger(channels);
  split.connect(merge, 0, (pair-1)*2);
  split.connect(merge, 1, (pair-1)*2+1);
  merge.connect(context.destination);
  mix.connect(split);
  return () => { mix.disconnect(split); split.disconnect(); merge.disconnect(); };
}

export class DeckAudio {
  constructor(pcm, routeReport = () => {}) {
    this.pcm = pcm;
    this.routeReport = routeReport;
    this.settings = { deviceId:'', muted:true, gain:1, delayMs:0, clipGain:1 };
    this.revision = 0;
    this.effect = null;
    this.queue = Promise.resolve();
  }
  static async devices() {
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const outputs = devices.filter(d => d.kind === 'audiooutput' && d.deviceId &&
      !['default','communications'].includes(d.deviceId))
      .map(d => ({ deviceId:d.deviceId, label:d.label || 'Sortie audio' }));
    if ('setSinkId' in AudioContext.prototype) outputs.unshift({ deviceId:METER_BUS, label:'Bus de mesure 48 kHz • sans sortie physique' });
    return outputs;
  }
  removeTap() {
    if (!this.tap) return;
    this.tap.port.onmessage = null;
    this.tap.port.close();
    this.mix.disconnect(this.tap);
    this.tap.disconnect(); this.tap = null;
  }
  updateTap() {
    const active=this.video?.muted===false || !!this.effect?.source;
    if (this.settings.deviceId!==EMBEDDED || this.settings.muted || !active) {this.removeTap();return;}
    if (this.tap) return;
    this.tap=new AudioWorkletNode(this.context,'graphx-embedded-pcm',{channelCount:2,channelCountMode:'explicit'});
    this.tap.port.onmessage=event=>{
      const effectId=this.effect?.source && this.effect.id;
      if (this.settings.deviceId!==EMBEDDED || this.settings.muted || (!effectId && this.video?.muted!==false)) return;
      this.pcm({...this.identity,effectId:effectId||null,pcm:new Uint8Array(event.data)});
    };
    this.mix.connect(this.tap).connect(this.context.destination);
  }
  silence() {
    if (this.video) this.video.muted=true;
    if(this.gain){this.gain.gain.cancelScheduledValues(this.context.currentTime);this.gain.gain.value=0;}
    this.updateTap();
  }
  detach() {
    this.fadeEvents?.abort();this.fadeEvents=null;
    this.fade?.disconnect();this.fade=null;this.fadeBounds=null;
    this.revision++;
    this.silence();
    this.source?.disconnect();this.delay?.disconnect();this.delay=null;
    this.source=this.video=null;this.playing=false;
  }
  attach(video,identity,trim={}) {
    this.detach(); this.identity=identity;
    this.video=video;video.muted=true;
    if (trim.fadeInMs || trim.fadeOutMs) {
      this.fadeBounds={inMs:trim.inMs,outMs:trim.outMs,fadeInMs:trim.fadeInMs??0,fadeOutMs:trim.fadeOutMs??0};
      this.fadeEvents=new AbortController();
      const options={signal:this.fadeEvents.signal};
      video.addEventListener('waiting',()=>this.syncFade(true),options);
      video.addEventListener('playing',()=>this.syncFade(),options);
      video.addEventListener('ratechange',()=>this.syncFade(),options);
      video.addEventListener('timeupdate',()=>{
        if(!this.fadeAnchor || !this.playing || video.paused || video.seeking || video.muted)return;
        const expected=this.fadeAnchor.media+(this.context.currentTime-this.fadeAnchor.audio)*video.playbackRate;
        if(Math.abs(expected-video.currentTime)>.08)this.syncFade();
      },options);
    }
    if(this.context)this.connect();
  }
  connect() {
    if (this.video && !this.source)this.source=this.context.createMediaElementSource(this.video);
  }
  syncFade(waiting=false) {
    if (!this.fade || !this.playing || !this.video || this.video.paused) return;
    const {inMs,outMs,fadeInMs,fadeOutMs}=this.fadeBounds;
    const end=outMs ?? this.video.duration*1000;
    const media=this.video.currentTime, now=this.context.currentTime, rate=this.video.playbackRate;
    const curve=planClipFade(inMs,end,fadeInMs,fadeOutMs,media*1000);
    const gain=this.fade.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(curve.gain,now);
    this.fadeAnchor=waiting ? null : {audio:now,media};
    if (!waiting && rate>0) for(const {offsetMs,gain:level} of curve.ramps)
      gain.linearRampToValueAtTime(level,now+offsetMs/(rate*1000));
  }
  resetDelay(milliseconds) {
    this.source?.disconnect();this.delay?.disconnect();
    this.delay=this.context.createDelay(.501);
    this.delay.delayTime.value=milliseconds/1000;
    this.fade?.disconnect();this.fade=null;this.fadeAnchor=null;
    if(this.fadeBounds && this.source) {
      this.fade=this.context.createGain();this.fade.gain.value=0;
      this.source.connect(this.fade).connect(this.delay);
    } else this.source?.connect(this.delay);
    this.delay.connect(this.gain);
  }
  createGraph() {
    if(!('setSinkId' in AudioContext.prototype))throw Error('Sélection de la sortie audio indisponible.');
    this.context=new AudioContext({sampleRate:48000,sinkId:{type:'none'}});
    this.gain=this.context.createGain();this.gain.gain.value=0;
    this.mix=this.context.createGain();this.mix.gain.value=0;
    this.mix.channelCountMode='explicit';this.mix.channelCount=2;
    this.gain.connect(this.mix);
    const split=this.context.createChannelSplitter(2);this.mix.connect(split);
    this.meters=[0,1].map(ch=>{
      const analyser=this.context.createAnalyser();analyser.fftSize=1024;split.connect(analyser,ch);
      return {analyser,samples:new Float32Array(analyser.fftSize)};
    });
    this.connect();
  }
  async selectRoute(settings) {
    if(!settings.deviceId && !this.context)return;
    if(!this.context)this.createGraph();
    const pair=settings.channelPair ?? 1;
    const target=settings.deviceId;
    const direct=sinkless(target);
    const routeKey=JSON.stringify([target,pair]);
    if(this.routeKey!==routeKey || (!direct && this.routedChannels!==Math.min(32,this.context.destination.maxChannelCount))){
      this.disconnectOutput?.(); this.disconnectOutput=null; this.routeKey=null;
      let channels=0;
      try {
        if(direct) {
          if(pair!==1)throw Error('Cette sortie utilise les canaux 1/2.');
          if(this.context.sinkId?.type!=='none')await this.context.setSinkId({type:'none'});
          this.mix.connect(this.context.destination);
          this.disconnectOutput=()=>this.mix.disconnect(this.context.destination);
          channels=2;
        } else {
          if(this.context.sinkId!==target){
            const devices=await DeckAudio.devices();
            if(!devices.some(d=>d.deviceId===target))throw Error('Sortie audio sélectionnée absente.');
            await this.context.setSinkId(target);
          }
          const output=this.context.destination;
          channels=Math.min(32,output.maxChannelCount);
          if(channels<2 || pair*2>channels)throw Error('Paire stéréo indisponible sur cette sortie.');
          output.channelInterpretation='discrete';output.channelCount=channels;
          this.disconnectOutput=connectStereoPair(this.context,this.mix,channels,pair);
        }
        this.routeKey=routeKey;this.routedChannels=channels;
        this.routeReport({deviceId:target,channelPair:pair,channels,routeRevision:settings.routeRevision});
      } catch(error) {
        this.setMaster(0);this.removeTap();
        this.routeReport({deviceId:target,channelPair:pair,channels,routeRevision:settings.routeRevision,error:error.message});
        throw error;
      }
    }
    if(settings.deviceId===EMBEDDED) {
      if(!this.workletReady)this.workletReady=this.context.audioWorklet.addModule('/deck-pcm-worklet.mjs').catch(e=>{this.workletReady=null;throw e;});
      await this.workletReady;
    }
  }
  checkDeviceLayout() {
    if(!this.routeKey || sinkless(this.settings.deviceId))return;
    if(this.routeKey!==JSON.stringify([this.settings.deviceId,this.settings.channelPair??1]))return;
    const channels=Math.min(32,this.context.destination.maxChannelCount);
    if(this.routedChannels===channels)return;
    this.disconnectOutput?.();this.disconnectOutput=null;this.routeKey=null;
    this.setMaster(0);this.settings={...this.settings,muted:true};this.silence();
    this.routeReport({deviceId:this.settings.deviceId,channelPair:this.settings.channelPair??1,routeRevision:this.settings.routeRevision,channels,
      error:'La configuration des canaux a changé. Vérifier la paire et appliquer la route.'});
  }
  setMaster(gain) {
    if (!this.mix) return;
    const param=this.mix.gain,time=this.context.currentTime;
    param.cancelScheduledValues(time);
    if(gain===0)param.value=0;
    else param.setTargetAtTime(gain,time,.003);
  }
  configure(settings,playing) {
    const unchanged=this.settings.deviceId===settings.deviceId && this.settings.channelPair===settings.channelPair && this.settings.delayMs===settings.delayMs;
    const wasPlaying=this.playing;
    this.playing=playing;this.settings=settings;
    if (!settings.deviceId || settings.muted || !unchanged) this.setMaster(0);
    if (playing && wasPlaying && unchanged && !settings.muted && this.video?.muted===false) {
      this.setMaster(settings.gain);
      this.gain.gain.setTargetAtTime(settings.clipGain??1,this.context.currentTime,.003);
      return this.queue;
    }
    this.silence();
    const revision=++this.revision;
    this.queue=this.queue.catch(()=>{}).then(async()=>{
      if(revision!==this.revision)return;
      await this.selectRoute(settings);
      if(revision!==this.revision || !this.context)return;
      if(!settings.deviceId||settings.muted){this.setMaster(0);this.removeTap();return;}
      this.setMaster(settings.gain);
      if(this.effect?.delay)this.effect.delay.delayTime.value=(settings.delayMs||0)/1000;
      if(!playing || !this.video){this.updateTap();return;}
      this.resetDelay(settings.delayMs||0);
      await this.context.resume();
      if(revision!==this.revision||!this.playing||this.settings.muted||!this.video)return;
      this.gain.gain.setTargetAtTime(settings.clipGain??1,this.context.currentTime,.003);
      this.syncFade();this.video.muted=false;this.updateTap();
    });
    return this.queue;
  }
  stopEffect(id) {
    if(!this.effect || id && this.effect.id!==id)return;
    const voice=this.effect;this.effect=null;
    if(voice.source){voice.source.onended=null;try{voice.source.stop();}catch{}voice.source.disconnect();}
    voice.delay?.disconnect();voice.gain?.disconnect();
    this.updateTap();
  }
  async startEffect({id,buffer,positionMs,endMs,gain,settings}) {
    this.stopEffect();
    const voice=this.effect={id};
    await this.configure(settings,this.playing);
    if(this.effect!==voice)return;
    if(!settings.deviceId || settings.muted){this.stopEffect(id);return;}
    await this.context.resume();
    if(this.effect!==voice || this.settings.muted)return;
    const offset=Math.max(0,positionMs/1000), remaining=Math.min(buffer.duration,endMs==null?buffer.duration:endMs/1000)-offset;
    if(remaining<=0){this.stopEffect(id);return;}
    voice.source=this.context.createBufferSource();
    voice.source.buffer=buffer;
    voice.gain=this.context.createGain();voice.gain.gain.value=gain;
    voice.delay=this.context.createDelay(.501);voice.delay.delayTime.value=(this.settings.delayMs||0)/1000;
    voice.source.connect(voice.delay).connect(voice.gain).connect(this.mix);
    voice.source.onended=()=>this.stopEffect(id);
    this.setMaster(this.settings.gain);this.updateTap();
    voice.source.start(0,offset,remaining);
  }
  levels() {
    if (this.settings.muted || (this.video?.muted!==false && !this.effect?.source)) return {peak:0,rms:0,leftPeak:0,rightPeak:0};
    return this.readBus();
  }
  readBus() {
    this.checkDeviceLayout();
    if (!this.meters) return {peak:0,rms:0,leftPeak:0,rightPeak:0};
    let sum=0;
    const peaks=this.meters.map(({analyser,samples})=>{
      analyser.getFloatTimeDomainData(samples);
      let peak=0;for(const sample of samples){peak=Math.max(peak,Math.abs(sample));sum+=sample*sample;}return peak;
    });
    return {peak:Math.max(...peaks),rms:Math.sqrt(sum/(this.meters[0].samples.length*2)),leftPeak:peaks[0],rightPeak:peaks[1]};
  }
}

// Independent audio-only cursor. Opening or stopping it never seeks the held video frame.
export class CueMonitor {
  stop() {
    this.serial = (this.serial || 0)+1;
    clearInterval(this.interval);
    if (this.element) {
      this.element.muted=true; this.element.pause();
      this.element.removeAttribute('src'); this.element.load(); this.element = null;
    }
    this.gain?.disconnect();
    this.context?.close().catch(()=>{});
    this.context = this.gain = null;
  }
  async start(command, report) {
    this.stop();
    const epoch=this.serial, id=command.pfl.id, deviceId=command.pfl.deviceId;
    const valid=()=>this.serial===epoch;
    const finish=(state,error) => { if (valid()) { this.stop(); report({id,state,error}); } };
    try {
      if (deviceId === EMBEDDED || !deviceId || deviceId === command.audio.deviceId) throw Error('Route casque identique au programme ou indisponible.');
      if (!(await DeckAudio.devices()).some(d=>d.deviceId===deviceId)) throw Error('Casque déconnecté.');
      if (!valid()) return;
      const ctx=this.context=new AudioContext({sampleRate:48000,sinkId:{type:'none'}});
      if (deviceId !== METER_BUS) await ctx.setSinkId(deviceId);
      if (!valid()) return;
      const media=this.element=new Audio();
      media.muted=true; media.preload='auto';
      const source=ctx.createMediaElementSource(media);
      this.gain=ctx.createGain(); this.gain.gain.value=.5;
      const analyser=ctx.createAnalyser(); analyser.fftSize=1024;
      const samples=new Float32Array(analyser.fftSize);
      source.connect(this.gain).connect(analyser).connect(ctx.destination);
      media.addEventListener('ended',()=>finish('Off'),{once:true});
      media.addEventListener('error',()=>finish('Error','Échec du décodage de préécoute.'),{once:true});
      media.src=command.url;
      media.currentTime=command.positionMs/1000;
      await ctx.resume(); if (!valid()) return;
      await media.play(); if (!valid()) return;
      media.muted=false; report({id,state:'Listening',peak:0});
      this.interval=setInterval(()=>{
        if (!valid()) return;
        if (command.outMs!=null && media.currentTime*1000>=command.outMs) {finish('Off');return;}
        analyser.getFloatTimeDomainData(samples);
        let peak=0;for(const sample of samples) peak=Math.max(peak,Math.abs(sample));
        report({id,state:'Listening',peak});
      },50);
    } catch (e) { finish('Error',e.message); }
  }
}
