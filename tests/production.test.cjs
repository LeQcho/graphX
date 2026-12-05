'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {createProduction,createClipLayers} = require('../app/production.cjs');

async function rig(t,clipLayers) {
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-regie-'));
  const player={sessionId:'deck-1',generation:12,instanceId:'clip-4',state:'Idle',firstFrameReady:false,assets:[{id:'wipe',url:'/wipe'}]};
  const issued=[], sent=[], output={running:false,starting:false};
  const getPlayout=()=>({snapshot:()=>player,command:async action=>{
    issued.push(action.type);
    player.state=action.type==='playout.take'?'Playing':'Idle';
  }});
  const regie=createProduction({dataDir,getPlayout,clipLayers});
  regie.attach({send:m=>sent.push(m),displayId:()=>null,displays:()=>[],keyFill:()=>output,close(){},disconnect(){}});
  const make=(type,params={})=>({type,sessionId:regie.snapshot().sessionId,requestId:randomUUID(),...params});
  const act=(type,params={})=>regie.command(make(type,params));
  const cue=()=>Object.assign(player,{state:'Cued',firstFrameReady:true});
  t.after(async()=>{regie.close();await fs.rm(dataDir,{recursive:true,force:true});});
  return {regie,player,issued,sent,output,make,act,cue,dataDir,getPlayout};
}

test('la simulation refuse GO prématuré, respecte Preview courant et ne rejoue jamais le CUT',async t=>{
  const {act,regie,player,issued,make,cue}=await rig(t);
  await act('configure',{profile:{mode:'C'}});
  await act('sim.connect');
  assert.throws(()=>regie.assertHardwareStart());
  await assert.rejects(act('transition.in',{generation:12}),/première image/);
  cue();
  await act('sim.panel',{tied:true});
  await assert.rejects(act('transition.in',{generation:12}),/sélection/);
  await act('sim.panel',{tied:false});
  const take=make('transition.in',{generation:12});
  await Promise.all([regie.command(take),regie.command(take)]);
  assert.equal(regie.snapshot().switcher.program,5);
  assert.deepEqual(issued,['playout.take']);
  await act('sim.panel',{preview:3});
  await act('transition.out',{generation:player.generation});
  assert.equal(regie.snapshot().switcher.program,3);
  assert.deepEqual(issued,['playout.take','playout.stop']);
});

test('la perte du mélangeur, la reprise manuelle et un ancien callback annulent le CUT',async t=>{
  const {act,regie,sent,issued,cue}=await rig(t);
  await act('configure',{profile:{mode:'C',entryAsset:'wipe'}});
  await act('sim.connect');cue();
  await act('transition.in',{generation:12});
  const id=sent.at(-1).id;
  await act('sim.panel',{program:7});
  regie.report({type:'covered',id});
  assert.deepEqual(issued,[]);
  await act('transition.in',{generation:12});
  const second=sent.at(-1).id;
  await act('atem.disconnect');
  regie.report({type:'covered',id:second});
  assert.deepEqual(issued,[]);
});

test('la composition B attend la couverture et les pixels du clip avant de révéler le programme',async t=>{
  const {act,regie,sent,issued,cue}=await rig(t);
  await act('configure',{profile:{mode:'B',entryAsset:'wipe',entryCutMs:640}});cue();
  await act('transition.in',{generation:12});
  const request=sent.at(-1);assert.equal(request.cutMs,640);
  regie.report({type:'error',id:request.id,message:'Décodage impossible'});
  assert.deepEqual(issued,[]);
  await act('transition.in',{generation:12});const second=sent.at(-1);
  regie.report({type:'covered',id:second.id});regie.report({type:'covered',id:second.id});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(issued,['playout.take']);
  assert.equal(sent.at(-1).type,'waitDeck');
  regie.report({type:'deckPainted',id:second.id});
  assert.equal(sent.at(-1).type,'resume');
  regie.report({type:'ended',id:second.id});
  assert.equal(regie.snapshot().transition,null);
});

test('une nouvelle session reprend le profil sauvegardé avec sorties et automatisme désarmés',async t=>{
  const {act,dataDir,getPlayout}=await rig(t);
  await act('configure',{profile:{mode:'C',clipInput:8}});
  const reopened=createProduction({dataDir,getPlayout});
  try {const s=reopened.snapshot();assert.equal(s.mode,'A');assert.equal(s.profile.clipInput,8);assert.equal(s.owned,false);assert.equal(s.switcher.kind,'disconnected');}
  finally{reopened.close();}
});

test('les politiques en Split ciblent les instances à l’entrée et laissent les interventions de régie intactes',async t=>{
  const row=(key,layer)=>({key,cue:{layer,title:key},enteredAt:1,exitingAt:null});
  const state={revision:0,live:[row('logo',1),row('titre',2),row('score',3),row('chrono',4),row('supprime',5)]};
  const {act,regie,player,cue,sent}=await rig(t,createClipLayers(state,()=>{}));
  await act('configure',{profile:{mode:'C',entryAsset:'wipe',entryCutMs:640}});await act('sim.connect');
  cue();player.layerPolicies=['keep','hide','remove','hide','hide','keep','keep','keep'];
  await act('transition.in',{generation:12});const entry=sent.at(-1).id;
  assert.equal(state.revision,0);
  state.live.push(row('nouveau-score',3));
  regie.report({type:'covered',id:entry});await new Promise(r=>setImmediate(r));
  regie.report({type:'ended',id:entry});
  const live=key=>state.live.find(i=>i.key===key);
  assert.equal(live('logo').hiddenForClip,undefined);assert.equal(live('score'),undefined);
  assert.equal(live('nouveau-score').hiddenForClip,undefined);
  assert.equal(live('titre').hiddenForClip,entry);assert.equal(live('chrono').hiddenForClip,entry);
  live('titre').exitingAt=42;state.live.push(row('nouveau-titre',2));
  live('chrono').cue.title='Corrigé pendant le clip';state.live=state.live.filter(i=>i.key!=='supprime');
  await act('transition.out',{generation:12});await new Promise(r=>setImmediate(r));
  assert.equal(live('titre').hiddenForClip,entry);assert.equal(live('nouveau-titre').hiddenForClip,undefined);
  assert.equal(live('chrono').hiddenForClip,undefined);assert.equal(live('chrono').cue.title,'Corrigé pendant le clip');
  assert.equal(live('supprime'),undefined);assert.equal(live('score'),undefined);
});
