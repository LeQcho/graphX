'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {randomUUID,createHash}=require('node:crypto');
const {createProduction}=require('../app/production.cjs');
const {version}=require('../package.json');

const assetId='a'.repeat(64),frameHash='b'.repeat(64);
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await delay(5);}throw Error('État attendu absent');}

async function fixture(t,settings={}){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-qualification-test-'));
  const root=path.join(dir,'qualification');
  await fs.mkdir(root,{mode:0o700});
  const material=Buffer.from('synthetic test capture only');
  await fs.writeFile(path.join(root,'fixture.bin'),material,{mode:0o600});
  const now=new Date().toISOString();
  const graphxDSK={number:2,fill:3,key:4,preMultiplied:true,clip:0,gain:1,inverse:false},replayDSK={number:1,fill:1,key:2};
  const patch={address:'192.0.2.2',model:'Mock',uniqueId:'mock',me:1,graphxDSK,replayDSK};
  const gfx={deviceId:'g',groupId:'g-unit',fps:50},clean={deviceId:'c',groupId:'c-unit',fps:50};
  const masked={kind:'masked',assetId,frameHash,cutMs:160,ptsMs:160,startMs:0,endMs:null,opaqueFromMs:80,opaqueToMs:600};
  const approval={schema:1,id:'fixture',graphxVersion:version,mode:'C',switcher:patch,clipInput:5,
    graphics:gfx,clean,audio:{deviceId:'',delayMs:0},driverVersion:'test',switcherFirmware:'offline-fixture',approvedAt:now,approvedBy:{regie:'test',son:'test'},
    transitions:{in:masked,out:masked},budgets:{observationMaxMs:900,presentationMaxMs:80,cutMaxMs:25,marginMs:8,holdMaxMs:200},
    captures:[{file:'fixture.bin',sha256:createHash('sha256').update(material).digest('hex'),roles:['program','key-fill','clean','audio'],recordedAt:now}]};
  if(settings.approveReturn){
    approval.autoReturn={enabled:true,capture:settings.capture||'fixture.bin'};
    approval.captures[0].roles.push('auto-return');
  }
  await fs.writeFile(path.join(root,'atem.json'),JSON.stringify(approval),{mode:0o600});
  const deck={state:'Idle',sessionId:'a',generation:4,instanceId:'b',assetId:'movie',assets:[{id:assetId,url:'/unused'}],hold:true,
    firstFrameReady:false,selectedPlaylistId:'test',playlists:[{id:'test',mode:'manual'}]};
  const issued=[],sent=[],calls=[],recovery=[];
  let publish,physical=false;
  const regie=createProduction({dataDir:dir,clearGraphics(){},stopKeyFill(){recovery.push('key.stop');},getPlayout:()=>({snapshot:()=>deck,protectEnd(value){deck.protectedEnd=value;},command:async msg=>{
    issued.push(msg.type);
    if(msg.type==='audio.set' && settings.failMute)throw Error('Restauration en cours');
    const state={'playout.take':'Playing','playout.pause':'Paused','playout.stop':'Idle'}[msg.type];
    if(state)deck.state=state;
  }})});
  const facts={driverVersion:'test',audio:{deviceId:'',delayMs:0,muted:true},graphics:{...gfx,running:true},clean:{...clean,running:true}};
  const protect={onAir:true,masked:false,tie:false,transitioning:false};
  const hw={...patch,backgroundOnly:true,fadeToBlack:false,previewTransition:false,transitioning:false,program:1,preview:5,programChangeCount:0,
    inputs:[{id:1},{id:5},{id:7}],downstreamKeys:[{...replayDSK,...protect},{...graphxDSK,...protect}]};
  const report=()=>publish({...structuredClone(hw),receivedAt:Date.now()});
  const pulse=setInterval(()=>{if(publish)report();},70);
  const proof=(deviceId,hash)=>({deviceId,hash,tag:1,hardwareTimeUs:10500,observedAtMs:Date.now()});
  const native={send:m=>sent.push(m),keys:()=>[],displays:()=>[],displayId:()=>null,keyFill:()=>({running:physical}),cleanSummary:()=>({running:physical}),
    routeFacts:()=>facts,observe:(_,cb)=>{publish=cb;report();},disconnect(){publish=null;},close(){},
    abortStage(){},cancelCover(){},closeDisplay(){},holdClean(){recovery.push('clean.hold');},stopClean(){recovery.push('clean.stop');},
    async stageCleanFirstFrame(ids){return {...proof('c','c'.repeat(64)),...ids,...settings.stage};},
    async verifyPhysicalCover(hash){return {...proof('g',hash),...settings.cover};},
    async cut(_,intent,signal){calls.push(intent);if(settings.cut)return settings.cut(intent,signal,hw,report);
      hw.program=intent.expectedPreview;hw.preview=intent.expectedProgram;hw.programChangeCount++;report();
      return {state:'confirmed',program:hw.program,preview:hw.preview};}};
  regie.attach(native);
  t.after(async()=>{clearInterval(pulse);await regie.close();await fs.rm(dir,{recursive:true,force:true});});
  const run=(type,fields={})=>regie.command({type,sessionId:regie.snapshot().sessionId,requestId:randomUUID(),...fields});
  await run('configure',{profile:{mode:'C',entryAsset:assetId,exitAsset:assetId,entryCutMs:160,exitCutMs:160,autoReturn:!!settings.requestReturn,...settings.returnProfile}});
  await run('atem.observe',{address:patch.address});physical=true;
  const cue=()=>Object.assign(deck,{state:'Cued',firstFrameReady:true});
  const start=async()=>{cue();await run('transition.in',{generation:4});await until(()=>sent.some(m=>m.type==='stinger'));return sent.at(-1).id;};
  const covered=id=>regie.report({id,type:'covered',hash:frameHash,ptsMs:160});
  async function enter(){
    await run('atem.armQualified');const id=await start();covered(id);
    await until(()=>sent.some(e=>e.type==='resume' && e.id===id));regie.report({id,type:'ended'});return id;
  }
  return {root,approval,regie,run,hw,report,deck,issued,calls,sent,facts,start,covered,cue,recovery,enter};
}

test('qualified transport verifies presentation callbacks, confirms a single SDK exchange and returns to the current Preview',async t=>{
  const f=await fixture(t); await f.run('atem.armQualified'); assert.equal(f.regie.snapshot().qualified.armed,true);
  assert.throws(()=>f.regie.checkPlayout({type:'playout.take'}),/régie/);
  const id=await f.start(); assert.equal(f.calls.length,0);
  f.covered(id); f.covered(id);
  await until(()=>f.sent.some(m=>m.type==='resume'&&m.id===id));
  f.regie.report({type:'ended',id});assert.deepEqual(f.issued,['playout.take']);
  f.hw.preview=7;f.report();
  await f.run('transition.out',{generation:4});const end=f.sent.at(-1).id;f.covered(end);
  await until(()=>f.sent.some(m=>m.type==='resume'&&m.id===end));f.regie.report({type:'ended',id:end});
  assert.deepEqual(f.issued,['playout.take','playout.stop']);
  assert.deepEqual(f.calls.map(c=>[c.expectedProgram,c.expectedPreview]),[[1,5],[5,7]]);
});

test('modified capture, mismatched SDI group and stale hardware frame deny physical CUT',async t=>{
  const f=await fixture(t,{stage:{generation:3}});const original=await fs.readFile(path.join(f.root,'fixture.bin'));
  await fs.writeFile(path.join(f.root,'fixture.bin'),'changed');
  await assert.rejects(f.run('atem.armQualified'),/empreinte/);assert.equal(f.regie.snapshot().qualified.armed,false);
  await fs.writeFile(path.join(f.root,'fixture.bin'),original);
  f.facts.clean.groupId=f.facts.graphics.groupId;
  await assert.rejects(f.run('atem.armQualified'),/route clean/);f.facts.clean.groupId='c-unit';
  await f.run('atem.armQualified');f.cue();await f.run('transition.in',{generation:4});
  await until(()=>!f.regie.snapshot().transition);
  assert.equal(f.calls.length,0);assert.equal(f.issued.length,0);assert.equal(f.regie.snapshot().qualified.armed,false);
});

test('qualified end returns once to the live Preview through the normal cover and SDK guards',async t=>{
  const f=await fixture(t,{requestReturn:true,approveReturn:true});const entry=await f.enter();
  assert.equal(f.regie.snapshot().autoReturn.armed,true);
  f.deck.state='Ended';
  await until(()=>f.sent.some(m=>m.type==='stinger'&&m.id!==entry));
  const exit=f.regie.snapshot().transition.id;assert.equal(f.calls.length,1);
  f.hw.preview=7;f.report();
  f.covered(exit);f.covered(exit);
  await until(()=>f.sent.some(m=>m.type==='resume'&&m.id===exit));f.regie.report({type:'ended',id:exit});
  assert.deepEqual(f.calls.map(c=>[c.expectedProgram,c.expectedPreview]),[[1,5],[5,7]]);
  assert.deepEqual(f.issued,['playout.take','playout.stop']);
  f.deck.state='Ended';await delay(120);assert.equal(f.calls.length,2);
});

test('both the local capture and operator request are required to leave manual return',async t=>{
  const legacy=await fixture(t,{requestReturn:true}), manual=await fixture(t,{approveReturn:true});
  for(const f of [legacy,manual]){
    await f.enter();assert.equal(f.regie.snapshot().autoReturn.armed,false);f.deck.state='Ended';
  }
  await delay(120);for(const f of [legacy,manual])assert.equal(f.calls.length,1);
  assert.match(legacy.regie.snapshot().autoReturn.reason,/verrouillé/);
  const f=await fixture(t,{requestReturn:true,approveReturn:true,capture:'missing.bin'});
  await assert.rejects(f.run('atem.armQualified'),/capture Programme/);
});

test('a pinned or previous destination only narrows the existing qualified CUT to the operator’s Preview',async t=>{
  for(const [returnMode,expected] of [['previous',1],['fixed',7]]){
    const f=await fixture(t,{requestReturn:true,approveReturn:true,returnProfile:{returnMode,returnInput:7}});
    f.hw.inputs=f.hw.inputs.map(i=>({...i,name:'Caméra '+i.id}));
    f.cue();await assert.rejects(f.run('transition.in',{generation:4}),/désarmée/);
    await f.enter();assert.equal(f.regie.snapshot().returnTarget.input,expected);
    f.hw.preview=expected===7?1:7;f.report();
    await assert.rejects(f.run('transition.out',{generation:4}),/Placer Caméra .* en Preview/);
    assert.equal(f.calls.length,1);assert.deepEqual(f.issued,['playout.take']);
    f.hw.preview=expected;f.report();f.deck.state='Ended';
    await until(()=>f.regie.snapshot().transition?.direction==='out');
    const id=f.regie.snapshot().transition.id;f.covered(id);
    await until(()=>f.sent.some(m=>m.id===id&&m.type==='resume'));f.regie.report({id,type:'ended'});
    assert.deepEqual(f.calls.map(c=>[c.expectedProgram,c.expectedPreview]),[[1,5],[5,expected]]);
  }
});

test('missing fixed source and panel retarget during coverage both prevent physical CUT',async t=>{
  const f=await fixture(t,{returnProfile:{returnMode:'fixed',returnInput:7}});
  f.hw.inputs=f.hw.inputs.filter(i=>i.id!==7);f.report();
  await f.run('atem.armQualified');f.cue();await assert.rejects(f.run('transition.in',{generation:4}),/absente/);
  assert.equal(f.calls.length,0);
  f.hw.inputs.push({id:7,name:'Caméra sept'});f.report();await f.enter();
  f.hw.preview=7;f.report();await f.run('transition.out',{generation:4});
  const id=f.regie.snapshot().transition.id;f.hw.preview=1;f.report();f.covered(id);
  f.hw.preview=7;f.report();await delay(60);
  assert.equal(f.calls.length,1);assert.deepEqual(f.issued,['playout.take']);
  assert.equal(f.regie.snapshot().owned,true);assert.equal(f.regie.snapshot().transition,null);
});

test('manual takeover, pause, or reconnect before the end forfeits the automatic return',async t=>{
  for(const action of ['panel','pause','reconnect']){
    const f=await fixture(t,{requestReturn:true,approveReturn:true});await f.enter();
    if(action==='panel'){f.hw.programChangeCount+=2;f.report();}
    if(action==='pause')f.regie.checkPlayout({type:'playout.pause'});
    if(action==='reconnect'){
      await f.run('atem.disconnect');await f.run('atem.observe',{address:f.approval.switcher.address});
    }
    f.deck.state='Ended';await delay(120);
    assert.equal(f.regie.snapshot().autoReturn.armed,false);
    assert.equal(f.calls.length,1);assert.equal(f.sent.filter(m=>m.type==='stinger').length,1);
  }
});

test('loss of cover or DSK guard while the automatic return prepares leaves clip held',async t=>{
  const f=await fixture(t,{requestReturn:true,approveReturn:true});const entry=await f.enter();f.deck.state='Ended';
  await until(()=>f.sent.some(m=>m.type==='stinger'&&m.id!==entry));
  const exit=f.regie.snapshot().transition.id;
  f.hw.downstreamKeys[0].tie=true;f.report();f.covered(exit);await delay(120);
  assert.equal(f.calls.length,1);assert.deepEqual(f.issued,['playout.take']);
  assert.equal(f.regie.snapshot().qualified.armed,false);
});

test('a panel round trip between two observer snapshots revokes the arm',async t=>{
  const f=await fixture(t); await f.run('atem.armQualified');const id=await f.start();
  f.hw.programChangeCount+=2;f.report();f.covered(id);
  assert.equal(f.regie.snapshot().qualified.armed,false);assert.equal(f.calls.length,0);
});

test('decoder loss on Program retains SDI, rejects ordinary release and honours explicit shutdown',async t=>{
  const f=await fixture(t);await f.run('atem.armQualified');const id=await f.start();f.covered(id);
  await until(()=>f.sent.some(m=>m.id===id&&m.type==='resume'));f.regie.report({id,type:'ended'});
  assert.equal(f.calls.length,1);assert.equal(f.regie.decoderLost(),true);
  await assert.rejects(f.run('sdi.close'),/antenne/);
  assert.throws(()=>f.regie.assertHardwareStop(),/antenne/);
  assert.deepEqual(f.recovery,['clean.hold']);
  await f.run('safety.disable');
  assert.deepEqual(f.recovery,['clean.hold','clean.stop','key.stop']);assert.equal(f.calls.length,1);
});

test('a panel-only take protects Program before any GraphX TAKE, across observer loss and an unrelated mixer',async t=>{
  const f=await fixture(t);f.deck.state='Playing';
  f.hw.transitioning=true;f.report();assert.equal(f.deck.protectedEnd,true);
  f.hw.transitioning=false;
  f.hw.program=5;f.hw.preview=1;f.hw.programChangeCount++;f.report();
  assert.equal(f.regie.snapshot().qualified.armed,false);assert.equal(f.deck.protectedEnd,true);
  for(const type of ['playout.stop','playout.cue','playout.promoteNext','playout.takeNext','library.restore'])
    assert.throws(()=>f.regie.checkPlayout({type}));
  for(const type of ['playout.cueNext','playout.cancelNext'])assert.doesNotThrow(()=>f.regie.checkPlayout({type}));
  for(const type of ['sdi.close','display.close'])await assert.rejects(f.run(type),/antenne/);
  await f.run('safety.stop');assert.deepEqual(f.issued,['audio.set','playout.pause']);
  await f.run('safety.panic');assert.equal(f.issued.includes('playout.stop'),false);
  await f.run('atem.disconnect');assert.equal(f.regie.decoderLost(),true);
  f.hw.program=7;f.hw.programChangeCount++;
  await f.run('atem.observe',{address:'192.0.2.9'});assert.equal(f.deck.protectedEnd,true);
  assert.throws(()=>f.regie.assertHardwareStop(),/antenne/);
  await f.run('atem.observe',{address:f.approval.switcher.address});
  assert.equal(f.deck.protectedEnd,false);assert.doesNotThrow(()=>f.regie.assertHardwareStop());
  assert.deepEqual(f.calls,[]);assert.equal(f.issued.includes('playout.take'),false);
});

test('a reconnect to the same address without a hardware ID cannot prove a return to the same mixer',async t=>{
  const f=await fixture(t);f.hw.uniqueId=null;f.hw.program=5;f.report();
  await f.run('atem.disconnect');f.hw.program=1;
  await f.run('atem.observe',{address:f.approval.switcher.address});
  assert.throws(()=>f.regie.assertHardwareStop(),/antenne/);
  await f.run('safety.disable');assert.doesNotThrow(()=>f.regie.assertHardwareStop());
  assert.deepEqual(f.calls,[]);
});

test('explicit shutdown releases every physical output even when software mute fails',async t=>{
  const f=await fixture(t,{failMute:true});f.hw.program=5;f.report();
  await assert.rejects(f.run('safety.disable'),/Restauration/);
  assert.deepEqual(f.recovery,['clean.stop','key.stop']);
  assert.deepEqual(f.issued,['audio.set','playout.stop']);assert.deepEqual(f.calls,[]);
});

test('loss during an uncertain CUT preserves the clean image and bounds the frozen graphic cover',async t=>{
  const f=await fixture(t,{cut:async()=>({state:'unknown'})});
  await f.run('atem.armQualified');const id=await f.start();f.covered(id);
  await until(()=>f.regie.snapshot().transition?.phase==='Résultat à vérifier au pupitre');
  assert.equal(f.regie.decoderLost(),true);
  const remaining=f.regie.graphicsRendererLost();
  assert.ok(remaining>0 && remaining<=f.approval.budgets.holdMaxMs);
  assert.ok(f.regie.graphicsRendererLost()<=remaining);
  assert.deepEqual(f.recovery,['clean.hold']);assert.equal(f.calls.length,1);
  await until(()=>f.sent.some(m=>m.id===id&&m.type==='abort'));
  assert.equal(f.regie.graphicsRendererLost(),0);assert.equal(f.calls.length,1);
});

test('a late callback after abort or a takeover never cuts; unknown outcome retains coverage within its calibrated bound',async t=>{
  const f=await fixture(t,{cut:async()=>({state:'unknown'})});
  await f.run('atem.armQualified');const id=await f.start();f.hw.preview=7;f.report();
  f.covered(id);assert.equal(f.calls.length,0);assert.equal(f.regie.snapshot().qualified.armed,false);
  f.hw.preview=5;f.report();await f.run('atem.armQualified');
  await f.run('transition.in',{generation:4});await until(()=>f.sent.some(m=>m.type==='stinger'&&m.id!==id));
  const attempt=f.sent.at(-1).id;f.covered(attempt);
  await until(()=>f.regie.snapshot().transition?.phase==='Résultat à vérifier au pupitre');
  assert.equal(f.sent.some(m=>m.type==='abort'&&m.id===attempt),false);
  assert.equal(f.regie.snapshot().qualified.armed,false);
  await until(()=>f.sent.some(m=>m.type==='abort'&&m.id===attempt));
  assert.equal(f.calls.length,1);assert.equal(f.issued.length,0);
});

test('standby decode and cancellation never acquire the qualified M/E, promotion waits for confirmed return',async t=>{
  const f=await fixture(t);
  await f.run('atem.armQualified');
  const pending=await f.start();
  for(const type of ['playout.cueNext','playout.cancelNext'])assert.doesNotThrow(()=>f.regie.checkPlayout({type}));
  assert.throws(()=>f.regie.checkPlayout({type:'playout.promoteNext'}),/direct/);
  assert.equal(f.calls.length,0);
  f.covered(pending);
  await until(()=>f.sent.some(m=>m.type==='resume' && m.id===pending));
  f.regie.report({type:'ended',id:pending});
  assert.equal(f.hw.program,5);
  assert.doesNotThrow(()=>f.regie.checkPlayout({type:'playout.cueNext'}));
  assert.throws(()=>f.regie.checkPlayout({type:'playout.takeNext'}),/direct/);
  assert.deepEqual(f.issued,['playout.take']);
  f.hw.preview=7; f.report();
  await f.run('transition.out',{generation:4});
  const end=f.regie.snapshot().transition.id;
  assert.throws(()=>f.regie.checkPlayout({type:'playout.promoteNext'}),/direct/);
  f.covered(end);
  await until(()=>f.sent.some(m=>m.type==='resume' && m.id===end));
  f.regie.report({type:'ended',id:end});
  assert.equal(f.hw.program,7);
  assert.doesNotThrow(()=>f.regie.checkPlayout({type:'playout.promoteNext'}));
  assert.throws(()=>f.regie.checkPlayout({type:'playout.takeNext'}),/transition de régie/);
  assert.deepEqual(f.issued,['playout.take','playout.stop']);
  assert.deepEqual(f.calls.map(c=>[c.expectedProgram,c.expectedPreview]),[[1,5],[5,7]]);
  await f.run('atem.disconnect');
  assert.doesNotThrow(()=>f.regie.checkPlayout({type:'playout.cueNext'}));
  assert.throws(()=>f.regie.checkPlayout({type:'playout.promoteNext'}),/tally/);
});

test('une paire audio différente de la fiche ou une capacité insuffisante garde le CUT désarmé',async t=>{
  const f=await fixture(t);
  const approved={deviceId:'coreaudio:test',delayMs:100,channelPair:2};
  f.approval.audio=approved;
  await fs.writeFile(path.join(f.root,'atem.json'),JSON.stringify(f.approval),{mode:0o600});
  Object.assign(f.facts.audio,approved,{channels:2});
  await assert.rejects(f.run('atem.armQualified'),/paire stéréo/);
  f.facts.audio.channels=6; f.facts.audio.channelPair=1;
  await assert.rejects(f.run('atem.armQualified'),/paire stéréo/);
  f.facts.audio.channelPair=2; f.deck.audio={...f.facts.audio};
  await f.run('atem.armQualified');
  assert.throws(()=>f.regie.checkPlayout({type:'audio.set',channelPair:3}),/Désarmer/);
  assert.equal(f.calls.length,0);
});
