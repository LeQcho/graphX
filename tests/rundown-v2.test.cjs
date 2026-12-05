'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {createServer} = require('../app/server.cjs');

async function environment(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),'graphx-rundown-'));
  const server = createServer({dataDir});
  const url = await server.listen();
  t.after(async () => {await server.close();await fs.rm(dataDir,{recursive:true,force:true});});
  function envelope(type,fields={}) { const {sessionId,epoch}=server.rundown.snapshot(); return {sessionId,epoch,requestId:randomUUID(),type,...fields}; }
  const send = (type,fields) => server.rundown.command(envelope(type,fields));
  return {dataDir,server,url,send,envelope};
}

test('mixed rundown keeps stable targets, rejects edits after arming and persists only drafts',async t=>{
  const {server,send,dataDir,envelope} = await environment(t);
  const p = server.state.project, cue=p.cues[0];
  await send('add',{kind:'graphic',targetId:cue.id,projectId:p.id});
  await send('add',{kind:'note',label:'Monter le micro'});
  const [g,n] = server.rundown.snapshot().entries;
  await send('next'); assert.equal(server.rundown.snapshot().armedId,g.id);
  assert.deepEqual(server.state.live,[]);
  cue.title += ' modifié'; assert.equal(server.rundown.snapshot().ready,false);
  await assert.rejects(send('go',{id:g.id}),/changé/);
  await send('arm',{id:g.id});
  const a=envelope('go',{id:g.id});
  await Promise.all([server.rundown.command(a),server.rundown.command(a)]);
  assert.equal(server.state.live.filter(item=>item.cue.id===cue.id).length,1);
  assert.equal(server.rundown.snapshot().armedId,null);
  await assert.rejects(send('next'),/Limite/);
  await send('arm',{id:g.id});
  await send('edit',{id:g.id,skip:true});
  assert.equal(server.rundown.snapshot().armedId,null);
  await send('move',{id:n.id,delta:-1});
  assert.equal(server.rundown.snapshot().entries[0].id,n.id);
  const file=JSON.parse(await fs.readFile(path.join(dataDir,'rundown-v2.json'),'utf8'));
  assert.deepEqual(Object.keys(file).sort(),['entries','version']);
  const reopened = createServer({dataDir});
  await reopened.listen();
  try { assert.deepEqual(reopened.rundown.snapshot().entries,file.entries); assert.equal(reopened.rundown.snapshot().armedId,null); }
  finally {await reopened.close();}
});

test('mixed video GO requires real target generation and first-frame ACK; re-cue from another surface disarms it logically',async t=>{
  const {server,url,send}=await environment(t);
  const video=await fs.readFile(path.join(__dirname,'fixtures/playout/noir-rouge-son.mp4'));
  const reply=await fetch(url+'/api/v2/assets?name=mires.mp4',{method:'POST',headers:{'Content-Type':'video/mp4'},body:video});
  const {asset}=await reply.json();
  let prepare;const events=[];
  const decoder=server.playout.attachDecoder(m=>{events.push(m.type);if(m.type==='prepare')prepare=m;});
  await send('add',{kind:'video',targetId:asset.id});
  const id=server.rundown.snapshot().entries[0].id;
  await send('arm',{id});await assert.rejects(send('go',{id}),/première image/);
  const ack=m=>decoder.report({type:'ready',generation:m.generation,sessionId:m.sessionId,positionMs:0,durationMs:1000,width:16,height:16,framePtsMs:0,frameEndMs:40});
  ack(prepare);assert.equal(server.rundown.snapshot().ready,true);
  await server.playout.command({type:'playout.cue',requestId:randomUUID(),sessionId:prepare.sessionId,generation:prepare.generation,assetId:asset.id});
  ack(prepare);assert.equal(server.rundown.snapshot().ready,false);
  await assert.rejects(send('go',{id}));assert.equal(events.includes('play'),false);
  await send('arm',{id});ack(prepare);await send('go',{id});
  assert.equal(events.filter(type=>type==='play').length,1);
  assert.deepEqual(server.state.live,[]);
});

test('mixed transition tops delegate both stingers to the switcher, revoke a pending take and return via current Preview',async t=>{
  const {server,url,send,envelope}=await environment(t),deck=server.playout,p=server.production;
  const film=await fs.readFile(path.join(__dirname,'fixtures/playout/noir-rouge-son.mp4'));
  const r=await fetch(url+'/api/v2/assets?name=film.mp4',{method:'POST',headers:{'Content-Type':'video/mp4'},body:film});
  const {asset}=await r.json();let prepare;const sent=[],plays=[];
  const decoder=deck.attachDecoder(msg=>{if(msg.type==='prepare')prepare=msg;if(msg.type==='play')plays.push(msg);});
  p.attach({send:m=>sent.push(m),keys:()=>[],displays:()=>[],displayId:()=>null,keyFill:()=>({running:false}),close(){},disconnect(){}});
  const regie=(type,extra={})=>p.command({type,sessionId:p.snapshot().sessionId,requestId:randomUUID(),...extra});
  const ack=()=>decoder.report({type:'ready',generation:prepare.generation,sessionId:prepare.sessionId,positionMs:0,durationMs:1200,width:64,height:36,framePtsMs:0,frameEndMs:40});
  await regie('configure',{profile:{mode:'C',entryAsset:asset.id,exitAsset:asset.id,entryCutMs:160,exitCutMs:240}});
  await send('add',{kind:'transition.in',targetId:asset.id});await send('add',{kind:'transition.out'});
  const [entry,exit]=server.rundown.snapshot().entries;
  await send('arm',{id:entry.id});ack();assert.equal(server.rundown.snapshot().ready,false);
  await assert.rejects(send('go',{id:entry.id}),/désarmée/);assert.equal(sent.filter(m=>m.type==='stinger').length,0);
  const dc=()=>{const {sessionId,generation}=deck.snapshot();return {sessionId,generation,requestId:randomUUID()};};
  await deck.command({type:'playout.stop',...dc()});await regie('sim.connect');
  await send('arm',{id:entry.id});assert.equal(server.rundown.snapshot().ready,false);ack();
  await regie('sim.panel',{tied:true});await regie('sim.panel',{tied:false});
  await assert.rejects(send('go',{id:entry.id}),/réarmer/i);
  await send('arm',{id:entry.id});ack();await send('go',{id:entry.id});
  const cancelled=sent.at(-1);assert.equal(cancelled.cutMs,160);await send('disarm');
  p.report({type:'covered',id:cancelled.id});assert.equal(plays.length,0);assert.equal(p.snapshot().switcher.program,1);
  await send('arm',{id:entry.id});ack();const request=envelope('go',{id:entry.id});
  await Promise.all([server.rundown.command(request),server.rundown.command(request)]);
  const first=sent.at(-1);p.report({type:'covered',id:first.id});await new Promise(r=>setImmediate(r));p.report({type:'ended',id:first.id});
  assert.equal(plays.length,1);assert.equal(p.snapshot().switcher.program,5);
  await send('arm',{id:exit.id});await regie('sim.panel',{preview:9});assert.equal(server.rundown.snapshot().ready,false);
  await send('arm',{id:exit.id});await send('go',{id:exit.id});const second=sent.at(-1);
  assert.equal(second.cutMs,240);p.report({type:'covered',id:second.id});await new Promise(r=>setImmediate(r));p.report({type:'ended',id:second.id});
  assert.equal(p.snapshot().switcher.program,9);assert.equal(plays.length,1);assert.equal(deck.snapshot().state,'Idle');
});

test('groups move as blocks; audio uses the chosen output, local marks and the hold clock never start a clip',async t=>{
  const {server,send}=await environment(t),deck=server.playout;
  const decoder=deck.attachDecoder(()=>{});
  decoder.report({type:'devices',devices:[{deviceId:'graphx:meter',label:'Mesure'}]});
  const audio=async fields=>deck.command({type:'audio.set',requestId:randomUUID(),sessionId:deck.snapshot().sessionId,generation:deck.snapshot().generation,...fields});
  await send('add',{kind:'group',label:'Avant match'});await send('add',{kind:'note',label:'Attendre le réalisateur'});
  await send('add',{kind:'action',targetId:'marker',label:'Top régie',group:'Sport',plannedMs:120000});
  await send('add',{kind:'group',label:'Direct'});await send('add',{kind:'audio',targetId:'unmute'});
  await send('add',{kind:'audio',targetId:'mute'});
  const [g,n,m,h,on,off]=server.rundown.snapshot().entries;
  await send('move',{id:h.id,delta:-1});assert.deepEqual(server.rundown.snapshot().entries.map(e=>e.id),[h.id,on.id,off.id,g.id,n.id,m.id]);
  await send('arm',{id:on.id});assert.equal(server.rundown.snapshot().ready,false);
  await audio({deviceId:'graphx:meter',muted:true});await send('arm',{id:on.id});
  await send('go',{id:on.id});assert.equal(deck.snapshot().audio.muted,false);
  await send('next');await send('go',{id:off.id});assert.equal(deck.snapshot().audio.muted,true);
  await send('next');await send('go',{id:m.id});assert.equal(server.rundown.snapshot().marker.rowId,m.id);
  await send('hold');const timing=server.rundown.snapshot().timing;
  await new Promise(r=>setTimeout(r,25));assert.equal(server.rundown.snapshot().timing.elapsedMs,timing.elapsedMs);
  await assert.rejects(send('arm',{id:m.id}),/HOLD/);
  await send('resume');assert.equal(server.rundown.snapshot().timing.running,true);
  await send('stop');assert.deepEqual(server.rundown.snapshot().timing,{plannedMs:120000,elapsedMs:0,remainingMs:120000,running:false,current:null});
  assert.equal(server.rundown.snapshot().marker,null);assert.equal(deck.snapshot().state,'Idle');
  await assert.rejects(send('add',{kind:'action',targetId:'unknown',label:'Invalide'}),/inconnue/);
});
