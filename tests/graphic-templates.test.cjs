'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {createServer}=require('../app/server.cjs');

async function app(t) {
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-template-'));
  const server=createServer({dataDir});const url=await server.listen();
  t.after(async()=>{await server.close();await fs.rm(dataDir,{recursive:true,force:true});});
  const get=route=>fetch(url+route);
  const post=(route,obj,type='application/json')=>fetch(url+route,{method:'POST',headers:{'Content-Type':type},
    body:type==='application/json'?JSON.stringify(obj):obj});
  const act=async obj=>{const r=await post('/api/action',obj);const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;};
  return {get,post,act,server};
}

test('reusable sports scene adds independent copies, updates the live title without restarting the logo, score or clock',async t=>{
  const {get,act,server,post}=await app(t);
  const pack=(await (await get('/api/v2/templates')).json())[0];
  const titleField=pack.fields.find(f=>f.cueId==='titre'&&f.key==='title');
  assert.equal(titleField.kind,'text');
  const use={type:'templateUse',projectId:server.state.project.id,templateId:pack.id,themeId:pack.themes[0].id,
    fields:[{cueId:titleField.cueId,key:titleField.key,value:'Camille Dupont'}]};
  const before=structuredClone(server.state.project);
  const bad=await post('/api/action',{...use,fields:[{cueId:'score',key:'scoreHome',value:'invalid'}]});
  assert.equal(bad.status,400);assert.deepEqual(server.state.project,before);
  await act(use);
  const scene=server.state.project.cues.find(c=>c.id===server.state.selectedId);
  assert.equal(scene.type,'scene');assert.equal(scene.sceneCueIds.length,4);
  const cues=scene.sceneCueIds.map(id=>server.state.project.cues.find(c=>c.id===id));
  assert.deepEqual(cues.map(c=>c.type),['logo','score','stopwatch','lowerthird']);
  assert.ok(cues.every(c=>c.skip&&c.background===pack.themes[0].background));
  assert.equal(new Set(cues.map(c=>c.layer)).size,4);
  await act({type:'go',id:scene.id});
  const clock=server.state.live.find(i=>i.cue.type==='stopwatch');
  await act({type:'stopwatchTransport',key:clock.key,operation:'start'});
  const live=structuredClone(server.state.live);
  await act({...use,requestId:'same-copy'});await act({...use,requestId:'same-copy'});
  assert.deepEqual(server.state.live,live);
  assert.equal(server.state.project.cues.length,before.cues.length+10);
  assert.equal(server.state.selectedId,scene.id);
  const firstTitle=cues.find(c=>c.type==='lowerthird');
  await act({type:'edit',id:firstTitle.id,patch:{title:'Camille Robert'}});
  assert.deepEqual(server.state.live,live);
  await act({type:'updateLive',id:firstTitle.id});
  const updated=server.state.live.find(i=>i.cue.id===firstTitle.id);
  assert.equal(updated.cue.title,'Camille Robert');
  assert.equal(updated.enteredAt,live.find(i=>i.key===updated.key).enteredAt);
  assert.deepEqual(server.state.live.filter(i=>i.key!==updated.key),live.filter(i=>i.key!==updated.key));
  assert.equal((await (await get('/api/v2/templates')).json())[0].fields.find(f=>f.cueId==='titre'&&f.key==='title').value,titleField.value);
});

test('exported model carries its PNG to a fresh profile and rejects an invalid package without a partial cue',async t=>{
  const a=await app(t),b=await app(t);
  const bytes=await fs.readFile(path.join(__dirname,'../examples/Mire-alpha-1080.png'));
  const img=await (await a.post('/api/media',bytes,'image/png')).json();
  const added=await a.act({type:'add',kind:'logo'});
  await a.act({type:'edit',id:added.selectedId,patch:{media:img.name,title:'Club'}});
  const captured=await a.post('/api/v2/templates',{projectId:a.server.state.project.id,cueId:added.selectedId,name:'Logo club',category:'Sport'});
  assert.equal(captured.status,201);
  const template=await captured.json();
  const archive=Buffer.from(await (await a.get('/api/v2/templates/'+template.id+'/archive')).arrayBuffer());
  const bad=Buffer.from(archive);bad[bad.length-3]^=1;
  assert.equal((await b.post('/api/v2/templates/import',bad,'application/octet-stream')).status,400);
  const before=structuredClone(b.server.state.project);
  const imported=await b.post('/api/v2/templates/import',archive,'application/octet-stream');
  assert.equal(imported.status,201);
  const local=await imported.json();
  assert.equal(local.category,'Sport');assert.notEqual(local.id,template.id);
  assert.deepEqual(b.server.state.project,before);
  await b.act({type:'templateUse',projectId:before.id,templateId:local.id,requestId:crypto.randomUUID()});
  const copy=b.server.state.project.cues.at(-1);
  assert.equal(copy.title,'Club');assert.equal(copy.media,img.name);
  assert.deepEqual(Buffer.from(await (await b.get('/media/'+copy.media)).arrayBuffer()),bytes);
  await b.act({type:'undo'});
  assert.deepEqual(b.server.state.project,before);
});

test('JSON graphics import validates every typed row before adding the batch',async()=>{
  const {parseGraphicData}=await import('../web/csv.mjs');
  const rows=parseGraphicData('[{"nom":"Finale","type":"score","scoreHome":3,"scoreAway":2,"layer":4}]');
  assert.deepEqual(rows,[{type:'score',title:'Finale',scoreHome:3,scoreAway:2,layer:4,label:'Finale',skip:false}]);
  for(const input of ['[{"nom":"OK"},{"nom":"","fonction":"Bad"}]','[{"nom":"OK","layer":"xyz"}]','[{"nom":"OK","titre":"Dup"}]']){
    assert.throws(()=>parseGraphicData(input),/Ligne/);
  }
  assert.equal(parseGraphicData('nom;type;timerSeconds\nChrono;timer;90')[0].timerSeconds,90);
});

test('la copie de modèle et le fichier .graphx conservent les animations facultatives',async t=>{
  const a=await app(t),b=await app(t);const id=a.server.state.selectedId;
  const motion={enter:{effect:'fade',durationMs:2200,curve:'linear'},exit:{effect:'slide',durationMs:375,curve:'ease-in-out'},updateMs:480};
  await a.act({type:'edit',id,patch:{motion}});
  const file=Buffer.from(await (await a.get('/api/archive')).arrayBuffer());
  assert.equal((await b.post('/api/archive',file,'application/octet-stream')).status,200);
  assert.deepEqual(b.server.state.project.cues.find(c=>c.id===id).motion,motion);
  const item=await (await a.post('/api/v2/templates',{projectId:a.server.state.project.id,cueId:id,name:'Titre animé'})).json();
  const pack=Buffer.from(await (await a.get('/api/v2/templates/'+item.id+'/archive')).arrayBuffer());
  const imported=await (await b.post('/api/v2/templates/import',pack,'application/octet-stream')).json();
  await b.act({type:'templateUse',templateId:imported.id,projectId:b.server.state.project.id});
  assert.notEqual(b.server.state.selectedId,id);
  assert.deepEqual(b.server.state.project.cues.find(c=>c.id===b.server.state.selectedId).motion,motion);
});
