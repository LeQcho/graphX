'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { randomUUID } = require('node:crypto');
const { createPlayout } = require('../app/playout.cjs');

const buffer = Buffer.from('000000146674797069736f6d0000000069736f6d', 'hex');

async function rig(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'graphx-deck-test-'));
  const config = { dataDir: dir, changed() {}, record() {}, ...options };
  const deck = createPlayout(config);
  t.after(async () => { await deck.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const commands = [];
  const owner = deck.attachDecoder(m => commands.push(m));
  const { id } = await deck.import(Readable.from([buffer]), 'video/mp4', 'Séquence', buffer.length);
  const event = (type, options = {}) => owner.report({ ...commands.at(-1), type, positionMs: 0, ...options });
  const action = (type, fields = {}) => {
    const { sessionId, generation } = deck.snapshot();
    return deck.command({ requestId: randomUUID(), sessionId, generation, type, ...fields });
  };
  const ready = (details = {}) => event('ready', { durationMs: 1000, framePtsMs: 0, width: 16, height: 16, ...details });
  return { dir, config, deck, commands, owner, id, action, event, ready };
}

test('GO is gated on a held frame for the current decoder, session, generation and IN', async t => {
  const { deck, id, commands, action, owner, ready, event } = await rig(t);
  await action('playout.cue', { assetId: id, inMs: 50 });
  const rejected = randomUUID();
  await assert.rejects(action('playout.take', { requestId: rejected }), /GO refusé/);
  const old = commands.at(-1);
  assert.equal(ready({ positionMs:50, framePtsMs:0 }), false, 'no interval proves the requested frame');
  assert.equal(deck.snapshot().state, 'Error');
  await action('playout.cue', { assetId:id, inMs:50 });
  assert.equal(owner.report({ ...old, type:'ready' }), false);
  assert.equal(ready({ positionMs:50, framePtsMs:40, frameEndMs:80 }), true);
  assert.equal(deck.snapshot().state, 'Cued');
  const staleSession = { sessionId:randomUUID() };
  assert.throws(() => action('playout.take', staleSession), /session/);
  const key = randomUUID();
  await Promise.all([action('playout.take', { requestId:key }), action('playout.take', { requestId:key })]);
  assert.equal(commands.filter(m => m.type === 'play').length, 1);
  assert.equal(deck.snapshot().state, 'Starting');
  assert.equal(event('playing', { positionMs:50 }), true);
  await assert.rejects(action('playout.take'), /GO refusé/);
  await action('playout.pause');
  assert.equal(event('paused', { positionMs:220 }), true);
  await action('playout.seek', { positionMs:300 });
  assert.equal(deck.snapshot().firstFrameReady, false);
  assert.equal(ready({ positionMs:300, framePtsMs:280, frameEndMs:320 }), true);
  const previous = commands.at(-1);
  await action('playout.stop');
  assert.equal(owner.report({ ...previous, type:'ready' }), false);
  assert.equal(deck.snapshot().state, 'Idle');
});

test('an early GO is not replayed after ready; decoder timeouts and replacement fail closed', async t => {
  const { deck, id, commands, action, owner, ready } = await rig(t, { ackTimeoutMs:15 });
  await action('playout.cue', {assetId:id});
  const key = randomUUID();
  await assert.rejects(action('playout.take', {requestId:key}), /GO refusé/);
  assert.ok(ready());
  await assert.rejects(action('playout.take', {requestId:key}), /GO refusé/);
  assert.equal(commands.filter(m=>m.type==='play').length, 0);
  assert.equal(deck.receipt(key).state, 'rejected');
  deck.attachDecoder(m=>commands.push(m));
  assert.equal(deck.snapshot().state,'Error');
  assert.equal(owner.report({ type:'devices',devices:[] }), false);
  await action('playout.cue',{assetId:id});
  await new Promise(resolve=>setTimeout(resolve,35));
  assert.equal(deck.snapshot().state,'Error');
  assert.equal(commands.at(-1).type,'stop');
  await assert.rejects(action('playout.take'), /GO refusé/);
});

test('playlists persist independently and advance only through another confirmed decoded frame', async t => {
  const { deck, config, id, action, event, commands, ready } = await rig(t);
  await action('playlist.create',{name:'Finale'});
  const list = deck.snapshot().playlists.find(p=>p.name==='Finale');
  await action('playlist.select',{playlistId:list.id});
  await action('playlist.set',{expectedIds:[],ids:[id,id]});
  await assert.rejects(action('playlist.set',{expectedIds:[],ids:[]}), /a changé/);
  await action('playlist.mode',{mode:'next'});
  await action('playout.next');
  assert.equal(deck.snapshot().playlistCursor,0);
  assert.ok(ready());
  await action('playout.take');
  event('playing');
  event('ended',{positionMs:1000});
  assert.equal(deck.snapshot().playlistCursor,1);
  assert.equal(commands.at(-1).type,'prepare');
  assert.equal(deck.snapshot().state,'Preparing');
  ready();
  assert.equal(commands.at(-1).type,'play');
  event('playing'); event('ended',{positionMs:1000});
  assert.equal(deck.snapshot().state,'Ended');
  const restarted=createPlayout(config);
  try {
    assert.equal(restarted.snapshot().state,'Idle');
    assert.equal(restarted.snapshot().decoderConnected,false);
    assert.deepEqual(restarted.snapshot().playlist,[id,id]);
    assert.equal(restarted.snapshot().selectedPlaylistId,list.id);
    assert.equal(restarted.snapshot().firstFrameReady,false);
    assert.equal(restarted.snapshot().audio.muted,true);
  } finally { await restarted.close(); }
});

test('on-air tally holds the last frame over a configured clear, loop or auto-next', async t => {
  for(const mode of ['clear','loop','next']){
    const {deck,id,commands,action,event,ready}=await rig(t);
    await action('playlist.set',{expectedIds:[],ids:[id,id]});
    if(mode==='next')await action('playlist.mode',{mode});
    await action('playout.cue',{assetId:id,hold:false,loop:mode==='loop'});
    ready();await action('playout.take');event('playing');
    deck.protectEnd(true);const count=commands.length, gen=deck.snapshot().generation;
    event('ended',{positionMs:1000});
    assert.equal(deck.snapshot().state,'Ended');assert.equal(deck.snapshot().generation,gen);
    assert.equal(deck.snapshot().protectedEnd,true);assert.equal(commands.length,count);
    deck.protectEnd(false);await action('playout.stop');assert.equal(commands.at(-1).preserveProgram,false);
  }
});

test('decoder errors on an exposed Program mute the deck and retain its pixels',async t=>{
  const {deck,id,commands,action,event,ready}=await rig(t);
  await action('playout.cue',{assetId:id,hold:false});ready();await action('playout.take');event('playing');
  deck.protectEnd(true);event('error',{message:'décodage interrompu'});
  assert.equal(deck.snapshot().state,'Error');assert.equal(commands.at(-1).preserveProgram,true);
});

test('stop invalidates automatic loop and missing asset never reaches the decoder', async t => {
  const { deck, action, event, id, commands, ready, owner } = await rig(t);
  await action('playout.configure',{assetId:id,inMs:100,outMs:500,loop:true,hold:false});
  await action('playout.cue',{assetId:id});
  ready({positionMs:100,framePtsMs:100});
  await action('playout.take');
  event('playing',{positionMs:100}); event('ended',{positionMs:500});
  const next=commands.at(-1);
  assert.equal(next.type,'prepare');
  assert.equal(next.positionMs,100);
  await action('playout.stop');
  assert.equal(owner.report({...next,type:'ready',durationMs:1000,framePtsMs:100,width:1,height:1}),false);
  assert.equal(commands.filter(m=>m.type==='play').length,1);
  await fs.unlink(deck.library.file(deck.library.find(id)));
  await assert.rejects(action('playout.cue',{assetId:id}),/absent/);
  assert.equal(deck.snapshot().state,'Idle');
});

test('audio is muted until explicitly routed and resets on device loss', async t => {
  const { deck, action, owner, commands }=await rig(t);
  await assert.rejects(action('audio.set',{muted:false}),/sortie/);
  assert.ok(owner.report({type:'devices',devices:[{deviceId:'usb',label:'Console'}]}));
  await action('audio.set',{deviceId:'usb',gain:0.5,muted:false,delayMs:0,clipGain:1});
  assert.deepEqual(commands.at(-1).audio,{deviceId:'usb',gain:0.5,muted:false,delayMs:0,clipGain:1,channelPair:1,routeRevision:1});
  owner.report({type:'devices',devices:[]});
  assert.equal(deck.snapshot().audio.muted,true);
  assert.equal(commands.at(-1).audio.deviceId,'');
});

test('same-length changes after CUE invalidate GO; a cold copy is rehashed before decode', async t=>{
  const {deck,action,config,id,ready,commands}=await rig(t);
  await action('playout.cue',{assetId:id}); ready();
  const file=deck.library.file(deck.library.find(id));
  const corrupted=Buffer.from(buffer);corrupted[corrupted.length-1]^=1;
  await fs.writeFile(file,corrupted);
  await assert.rejects(action('playout.take'),/a changé/);
  assert.equal(commands.filter(m=>m.type==='play').length,0);
  const reopened=createPlayout(config), sent=[];
  reopened.attachDecoder(m=>sent.push(m));
  try {
    await reopened.command({type:'playout.cue',assetId:id,requestId:randomUUID(),
      sessionId:reopened.snapshot().sessionId,generation:0});
    for(let i=0;i<100 && reopened.snapshot().state==='Preparing';i++) await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(reopened.snapshot().state,'Error');
    assert.match(reopened.snapshot().error,/Empreinte/);
    assert.equal(sent.filter(m=>m.type==='prepare').length,0);
  } finally { await reopened.close(); }
});

test('a corrupt index recovers its last good playlist and starts idle', async t=>{
  const {deck,action,config,id}=await rig(t);
  await action('playlist.set',{expectedIds:[],ids:[id]});
  await action('playlist.rename',{name:'Version suivante'});
  await fs.writeFile(deck.library.indexPath,'{');
  const recovered=createPlayout(config);
  try {
    assert.equal(recovered.snapshot().state,'Idle');
    assert.deepEqual(recovered.snapshot().playlist,[id]);
    assert.match(recovered.snapshot().libraryNotice,/sauvegarde/);
    assert.equal(recovered.snapshot().playlists[0].name,'Principale');
  } finally { await recovered.close(); }
});

test('audio calibration is recalled per destination; PFL is isolated and session-free after restart',async t=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-calibration-'));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const open=()=>createPlayout({dataDir:tmp,changed(){},record(){}});
  const send=(owner,type,fields={})=>{const s=owner.snapshot();return owner.command({type,sessionId:s.sessionId,generation:s.generation,requestId:randomUUID(),...fields});};
  let owner=open();
  let link=owner.attachDecoder(()=>{});
  link.report({type:'devices',devices:[{deviceId:'A',label:'Console A'},{deviceId:'B',label:'Console B'}]});
  await send(owner,'audio.set',{deviceId:'A',gain:.5,delayMs:95,muted:false});
  await send(owner,'audio.set',{deviceId:'B'});
  assert.equal(owner.snapshot().audio.muted,true);assert.equal(owner.snapshot().audio.delayMs,0);
  await assert.rejects(send(owner,'audio.set',{delayMs:501}));
  await assert.rejects(send(owner,'audio.pfl',{deviceId:'A',enabled:true}));
  await owner.close();
  owner=open();
  try{
    assert.equal(owner.snapshot().audio.deviceId,'');assert.equal(owner.snapshot().audio.muted,true);
    link=owner.attachDecoder(()=>{});
    link.report({type:'devices',devices:[{deviceId:'A',label:'Console A'}]});
    await send(owner,'audio.set',{deviceId:'A'});
    assert.equal(owner.snapshot().audio.delayMs,95);assert.equal(owner.snapshot().audio.gain,.5);
    assert.equal(owner.snapshot().audio.muted,true);
    await assert.rejects(send(owner,'audio.discover',{allowMicrophone:false}));
  }finally{await owner.close();}
});

test('private CUE rejects stale or invalid proofs and leaves the active transport and audio intact', async t => {
  const { deck, id, action, commands, ready, event, owner } = await rig(t);
  await action('playout.cue', {assetId:id});
  ready();
  await action('playout.take');
  event('playing');
  const current=deck.snapshot();
  await action('playout.cueNext',{assetId:id,expectedNextId:null});
  const first=commands.at(-1), ticket=first.nextId;
  assert.equal(first.type,'prepareNext');
  await assert.rejects(action('playout.cancelNext',{nextId:'old'}));
  await action('playout.cueNext',{assetId:id,inMs:50,expectedNextId:ticket});
  const second=commands.at(-1);
  assert.notEqual(ticket,second.nextId);
  const proof={type:'ready',positionMs:50,framePtsMs:40,frameEndMs:80,durationMs:800,width:16,height:16};
  assert.equal(owner.report({...first,...proof}),false);
  assert.equal(owner.report({...second,...proof,frameEndMs:49}),false);
  assert.equal(deck.snapshot().nextCue.state,'Error');
  assert.equal(deck.snapshot().generation,current.generation);
  assert.equal(deck.snapshot().instanceId,current.instanceId);
  assert.deepEqual(deck.snapshot().audio,current.audio);
  assert.equal(deck.snapshot().state,'Playing');
  assert.equal(commands.filter(m=>m.type==='stop').length,0);
  await action('playout.cueNext',{assetId:id,expectedNextId:second.nextId});
  owner.disconnect();
  assert.equal(deck.snapshot().nextCue,null);
});

test('promotion rechecks file identity and refuses a late GO when routing changed after adoption', async t => {
  const { deck,id,action,commands,owner }=await rig(t);
  const prepare=async()=>{
    await action('playout.cueNext',{assetId:id,expectedNextId:deck.snapshot().nextCue?.id || null});
    const {sessionId,nextId}=commands.at(-1);
    owner.report({sessionId,nextId,type:'ready',positionMs:0,framePtsMs:0,durationMs:1000,width:16,height:16});
    return nextId;
  };
  const id1=await prepare();
  await action('playout.takeNext',{nextId:id1});
  assert.equal(commands.at(-1).type,'adopt');
  assert.equal(deck.snapshot().state,'Preparing');
  assert.equal(deck.snapshot().firstFrameReady,false);
  assert.equal(commands.filter(m=>m.type==='play').length,0);
  deck.setTransportPolicy(input=>{if(input.type==='playout.takeNext')throw Error('Retour au direct à vérifier.');});
  const {sessionId,generation}=deck.snapshot();
  owner.report({sessionId,generation,type:'ready',positionMs:0,framePtsMs:0,durationMs:1000,width:16,height:16});
  assert.equal(deck.snapshot().state,'Cued');
  assert.match(deck.snapshot().notice,/direct/);
  assert.equal(commands.filter(m=>m.type==='play').length,0);
  await assert.rejects(action('playout.take'),/direct/);
  await action('playout.stop');
  const id2=await prepare();
  const file=deck.library.file(deck.library.find(id));
  await fs.appendFile(file,'changed');
  await assert.rejects(action('playout.promoteNext',{nextId:id2}),/changé/);
  assert.equal(deck.snapshot().nextCue.state,'Error');
  assert.equal(deck.snapshot().state,'Idle');
});

test('la paire audio suit le matériel déclaré et les crêtes restent lisibles après le Stop',async t=>{
  const {deck,id,action,owner,commands,ready,event}=await rig(t);
  owner.report({type:'devices',devices:[{deviceId:'USB6',label:'Console six voies'},{deviceId:'graphx:meter',label:'Mesure'}]});
  await action('audio.set',{deviceId:'USB6',muted:true});
  const report=(msg,details)=>owner.report({type:'audioRoute',deviceId:msg.deviceId,channelPair:msg.channelPair,routeRevision:msg.routeRevision,...details});
  const first=commands.at(-1).audio;
  assert.ok(report(first,{channels:6}));
  await assert.rejects(action('audio.set',{channelPair:4}),/Paire/);
  await assert.rejects(action('audio.set',{deviceId:'graphx:meter',channelPair:2}),/Paire/);
  await action('audio.set',{channelPair:3,muted:false});
  assert.equal(report(first,{channels:2,error:'ancienne réponse'}),false);
  const final=commands.at(-1).audio;assert.ok(report(final,{channels:6}));
  await action('playout.cue',{assetId:id});ready();await action('playout.take');event('playing',{positionMs:0});
  event('meters',{peak:1.04,leftPeak:.4,rightPeak:1.04,rms:.35});
  event('meters',{peak:.2,leftPeak:.2,rightPeak:.1,rms:.08});
  await action('playout.stop');
  assert.equal(deck.snapshot().audio.overload,true);assert.equal(deck.snapshot().audio.leftHold,.4);assert.equal(deck.snapshot().audio.rightHold,1.04);
  await action('audio.resetPeaks');assert.equal(deck.snapshot().audio.overload,false);assert.equal(deck.snapshot().audio.rightHold,0);
  assert.ok(report(final,{channels:2,error:'Paire stéréo indisponible sur cette sortie.'}));
  assert.equal(deck.snapshot().audio.muted,true);assert.match(deck.snapshot().audio.routeError,/indisponible/);
});
