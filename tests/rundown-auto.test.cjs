'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {createServer}=require('../app/server.cjs');

async function environment(t,options={}){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-auto-conduite-'));
  const server=createServer({dataDir:dir,...options}),url=await server.listen(),requests=[];
  const state=()=>server.rundown.snapshot();
  async function connect(){
    const operatorId=randomUUID(),abort=new AbortController();requests.push(abort);
    const response=await fetch(url+'/api/events?heartbeat=1&conductor='+operatorId,{signal:abort.signal});
    assert.equal(response.status,200);await response.body.getReader().read();
    return {operatorId,abort};
  }
  const owner=await connect();
  const send=async(type,fields={})=>{
    const {epoch,sessionId}=state();
    return server.rundown.command({type,sessionId,epoch,requestId:randomUUID(),operatorId:owner.operatorId,...fields});
  };
  const add=async(kind,fields)=>{await send('add',{kind,...fields});return state().entries.at(-1).id;};
  const mark=(label,plannedMs)=>add('action',{label,targetId:'marker',plannedMs});
  async function wait(fn){for(let i=0;i<100;i++){if(fn())return;await delay(15);}assert.ok(fn());}
  t.after(async()=>{for(const r of requests)r.abort();await server.close();await fs.rm(dir,{recursive:true,force:true});});
  return {server,dir,url,state,owner,connect,send,add,mark,wait};
}

test('mixed automation starts with a manual GO, observes row times and manual barriers, and skips notes and muted rows',async t=>{
  const {state,send,add,mark,server}=await environment(t);
  const a=await mark('Générique',100),b=await mark('Titre',20);
  const note=await add('note',{label:'Informer la régie'}),skipped=await mark('Ignoré',5);
  await send('move',{id:note,delta:-1});await send('edit',{id:skipped,skip:true});
  await add('audio',{targetId:'unmute'});
  assert.equal(state().automation.phase,'Manual');
  await send('auto.arm',{id:a});await send('auto.pulse');
  assert.equal(state().automation.phase,'Armed');assert.equal(state().marker,null);
  await send('go',{id:a});await send('auto.pulse');assert.equal(state().marker.rowId,a);
  await delay(110);await send('auto.pulse');assert.equal(state().armedId,b);
  await Promise.all([send('auto.pulse'),send('auto.pulse')]);assert.equal(state().marker.rowId,b);
  await delay(30);await send('auto.pulse');
  assert.equal(state().automation.phase,'Manual');assert.match(state().automation.reason,/GO manuel/);
  assert.equal(server.playout.snapshot().audio.muted,true);assert.equal(state().armedId,null);
});

test('connection loss, lease expiry and reconnect never repeat an armed GO; HOLD and Stop preempt without automatic resume',async t=>{
  const {state,owner,connect,wait,send,mark}=await environment(t);
  const first=await mark('Court',10),last=await mark('Long',5000);
  await send('auto.arm',{id:first});await send('go',{id:first});owner.abort.abort();
  await wait(()=>state().automation.phase==='Manual');assert.equal(state().marker.rowId,first);
  const other=await connect(),fields={operatorId:other.operatorId};
  await assert.rejects(send('auto.pulse',fields),/ne conduit pas/);
  await send('auto.arm',{id:first,...fields});await send('hold',fields);
  assert.equal(state().held,true);await send('resume',fields);assert.equal(state().automation.phase,'Manual');
  await send('auto.arm',{id:first,...fields});await send('go',{id:first,...fields});await send('stop',fields);
  assert.equal(state().marker,null);assert.equal(state().armedId,null);
  await send('auto.arm',{id:last,...fields});await delay(3150);
  assert.equal(state().automation.phase,'Manual');assert.equal(state().armedId,null);assert.equal(state().previous,null);
});

test('a pending clip waits for a new frame and for actual decoder end; pause from another surface wins',async t=>{
  const {server,state,url,send,add,mark}=await environment(t);
  const data=await fs.readFile(path.join(__dirname,'fixtures/playout/noir-rouge-son.mp4'));
  const upload=await fetch(url+'/api/v2/assets?name=mires.mp4',{method:'POST',headers:{'Content-Type':'video/mp4'},body:data});
  const {asset}=await upload.json(), messages=[];
  let prepared;const decoder=server.playout.attachDecoder(m=>{messages.push(m.type);if(m.type==='prepare')prepared=m;});
  const report=(type,extra)=>decoder.report({sessionId:prepared.sessionId,generation:prepared.generation,type,...extra});
  const ack=()=>report('ready',{positionMs:0,framePtsMs:0,frameEndMs:40,durationMs:600,width:64,height:36});
  const start=await mark('Intro',10),film=await add('video',{targetId:asset.id}),end=await mark('Fin',10);
  await send('auto.arm',{id:start});await send('go',{id:start});await delay(20);await send('auto.pulse');
  await send('auto.pulse');assert.equal(state().armedId,film);assert.equal(messages.includes('play'),false);
  ack();await send('auto.pulse');assert.equal(messages.filter(x=>x==='play').length,1);
  report('playing',{positionMs:0});await send('auto.pulse');assert.equal(state().previous.rowId,film);
  report('ended',{positionMs:600});await send('auto.pulse');await send('auto.pulse');
  assert.equal(state().previous.rowId,end);await delay(20);await send('auto.pulse');assert.match(state().automation.reason,/Fin du conducteur/);
  const deckCommand=async type=>{const d=server.playout.snapshot();
    return fetch(url+'/api/v2/commands',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({type,generation:d.generation,sessionId:d.sessionId,requestId:randomUUID()})});};
  await deckCommand('playout.stop');await send('auto.arm',{id:film});ack();await send('go',{id:film});report('playing',{positionMs:0});
  assert.equal((await deckCommand('playout.pause')).status,200);assert.equal(state().automation.phase,'Manual');
  assert.equal(state().armedId,null);assert.equal(server.playout.snapshot().state,'Pausing');
});

test('manual graphic takeover, loss of project identity and a blocking duration stop further actions',async t=>{
  const {server,state,url,send,add,mark}=await environment(t);
  const g=server.state.project,originalId=g.id,first=await mark('Départ',10);
  await add('graphic',{targetId:g.cues[0].id,projectId:g.id,plannedMs:10});
  const indefinite=await mark('Appel réalisateur',0);
  await assert.rejects(send('auto.arm',{id:indefinite}),/sans durée/);
  await send('auto.arm',{id:first});await send('go',{id:first});
  server.state.project.id=randomUUID();await send('auto.pulse');assert.equal(state().automation.phase,'Manual');
  server.state.project.id=originalId;
  await send('auto.arm',{id:first});await send('go',{id:first});
  const action=await fetch(url+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'go',id:g.cues[0].id})});
  assert.equal(action.status,200);assert.equal(state().automation.phase,'Manual');assert.equal(server.state.live.length,1);
  await assert.rejects(send('auto.arm',{id:first}),/hors antenne/);
});

test('HOLD cancels a graphic preparing asynchronously before it can reach program',async t=>{
  let block=false,release,started=false;
  const {server,send,add,state,wait}=await environment(t,{onPrepare:async cues=>{
    if(block){started=true;await new Promise(r=>{release=r;});}
    return cues.map(c=>({id:c.id,state:'ready'}));
  }});
  const project=server.state.project;
  const id=await add('graphic',{targetId:project.cues[0].id,projectId:project.id,plannedMs:100});
  await send('auto.arm',{id});block=true;
  const pending=send('go',{id});await wait(()=>started);await send('hold');
  block=false;release();await assert.rejects(pending);
  assert.equal(state().automation.phase,'Manual');assert.deepEqual(server.state.live,[]);
});

test('a previously opened console route must be muted before an automatic run, meter-only routing remains available',async t=>{
  const {server,state,send,mark}=await environment(t),deck=server.playout;
  const decoder=deck.attachDecoder(()=>{});
  decoder.report({type:'devices',devices:[{deviceId:'mock-console',label:'Console de test'},{deviceId:'graphx:meter',label:'Bus de mesure'}]});
  const audio=fields=>deck.command({type:'audio.set',requestId:randomUUID(),sessionId:deck.snapshot().sessionId,generation:deck.snapshot().generation,...fields});
  const id=await mark('Générique',1000);
  await audio({deviceId:'mock-console',muted:true});await audio({muted:false});
  assert.equal(deck.snapshot().state,'Idle');
  await assert.rejects(send('auto.arm',{id}),/hors antenne/);
  assert.equal(state().automation.phase,'Manual');
  await audio({deviceId:'graphx:meter',muted:true});await audio({muted:false});
  await send('auto.arm',{id});await send('go',{id});assert.equal(state().previous.rowId,id);
});

test('a live score correction returns an automated score graphic to manual control',async t=>{
  const {server,state,url,send,add,mark}=await environment(t);
  const p=server.state.project,score=p.cues.find(c=>c.type==='score');
  const id=await add('graphic',{targetId:score.id,projectId:p.id,plannedMs:180});await mark('Suivant',15);
  await send('auto.arm',{id});await send('go',{id});assert.equal(state().automation.phase,'Running');
  const previous=server.state.live[0].cue.scoreHome;
  const response=await fetch(url+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({type:'scoreAdjust',id:score.id,side:'home',amount:1})});
  assert.equal(response.status,200);assert.equal(server.state.live[0].cue.scoreHome,previous+1);
  assert.equal(state().automation.phase,'Manual');assert.equal(state().marker,null);
});
