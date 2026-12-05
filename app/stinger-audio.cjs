'use strict';

const { ipcMain } = require('electron');
const { randomUUID } = require('node:crypto');

// The graphics renderer reports visual positions. Only the deck renderer produces program PCM.
function createStingerAudio({ deckWindow, playout, failed, flush }) {
  const contents=deckWindow.webContents, pending=new Map(), ready=new Set();
  let active=null, last=null;
  const send = m => { if (!contents.isDestroyed()) contents.send('graphx:stinger-sound',m); };
  function stop(id) {
    if (!active || id && active.id!==id)return;
    const old=active;active=null;
    last={...old,phase:'Stopped',peak:0,rms:0,measured:false};send({type:'stop',id:old.id});
    if (playout.snapshot().state!=='Playing')flush();
  }
  function report(e,m) {
    if(e.sender!==contents || e.senderFrame!==contents.mainFrame || !m)return;
    if(m.type==='prepared') { pending.get(m.id)?.(m);return; }
    const observed=active?.id===m.id ? active : last?.id===m.id ? last : null;
    if(!observed)return;
    if(m.type==='failed' && observed===active){const reason=m.message || 'Piste sonore de stinger interrompue.';stop(m.id);failed(reason);return;}
    if(m.type==='meter' && m.phase===observed.phase && Number.isFinite(m.peak) && Number.isFinite(m.rms)) {
      observed.peak=m.peak;observed.rms=m.rms;observed.maxPeak=Math.max(observed.maxPeak,m.peak);observed.measured=m.measured===true;
    }
  }
  ipcMain.on('graphx:stinger-sound-report',report);
  function lost() {
    stop();ready.clear();
    for(const settle of pending.values()) settle({error:'Décodeur sonore perdu.'});
  }
  contents.on('render-process-gone',lost);
  return {
    async prepare(asset) {
      const id=randomUUID();
      const url=asset.mime==='video/quicktime'?'/api/v2/playout-proxy/'+asset.id:asset.url;
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>{pending.delete(id);reject(Error('Préchargement PCM du stinger dépassé.'));},20000);
        pending.set(id,m=>{clearTimeout(timeout);pending.delete(id);if(m.error)reject(Error(m.error));else resolve();});
        send({type:'prime',id,key:asset.id,url});
      });
      ready.delete(asset.id);ready.add(asset.id);
      while(ready.size>8)ready.delete(ready.values().next().value);
    },
    prepared(key) {return ready.has(key);},
    arm(m) {
      stop();
      if(m.sound) active={id:m.id,key:m.assetId,gain:m.soundGain,endMs:m.endMs,phase:'Armed',peak:0,rms:0,maxPeak:0};
    },
    visual(m) {
      if(!active || m.id!==active.id)return;
      if(['ended','error','abort'].includes(m.type)){stop(m.id);return;}
      if(m.type!=='sound' || !Number.isFinite(m.ptsMs) || m.ptsMs<0)return;
      const next=m.phase;
      if(!((next==='Playing' && ['Armed','Held'].includes(active.phase)) || (next==='Held' && active.phase==='Playing')))return;
      active.phase=next;active.peak=active.rms=0;active.measured=false;
      const s=playout.snapshot();
      send({type:next==='Held'?'hold':'play',id:active.id,key:active.key,gain:active.gain,endMs:active.endMs,
        positionMs:m.ptsMs,settings:{deviceId:s.audio.deviceId,muted:s.audio.muted,gain:s.audio.gain,delayMs:s.audio.delayMs,
        channelPair:s.audio.channelPair,routeRevision:s.audio.routeRevision,clipGain:s.clipGain??1}});
      if(next==='Held' && s.state!=='Playing')flush();
    },
    playing(id) { return !!id && active?.id===id && active.phase==='Playing'; },
    snapshot() {return active || last;},
    stop,
    close() {lost();ipcMain.removeListener('graphx:stinger-sound-report',report);contents.removeListener('render-process-gone',lost);}
  };
}
module.exports={ createStingerAudio };
