'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createServer } = require('../app/server.cjs');

const media = Buffer.from('000000146674797069736f6d0000000069736f6d', 'hex');

async function app(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-api-v2-'));
  const server=createServer({dataDir:dir});
  t.after(async()=>{ await server.close();await fs.rm(dir,{recursive:true,force:true}); });
  const url=await server.listen();
  const post=(route,value,type='application/json')=>fetch(url+route,{method:'POST',
    headers:{'Content-Type':type},body:type==='application/json'?JSON.stringify(value):value});
  const get=route=>fetch(url+route);
  const state=()=>get('/api/v2/state').then(r=>r.json());
  const command=async(type,extra={})=>{
    const {sessionId,generation}=await state();
    return post('/api/v2/commands',{sessionId,generation,requestId:crypto.randomUUID(),type,...extra});
  };
  const upload=async()=>{
    const r=await post('/api/v2/assets?name=Essai',media,'video/mp4');
    assert.equal(r.status,201);
    return (await r.json()).asset;
  };
  return {dir,server,url,post,get,state,command,upload};
}

test('catalog removal checks playlist occurrences, conductor and stingers before changing the library',async t=>{
  const {upload,get,post,command,state,server}=await app(t);
  const asset=await upload();
  const {selectedPlaylistId:defaultId}=await state();
  assert.equal((await command('playlist.set',{expectedIds:[],ids:[asset.id,asset.id]})).status,200);
  assert.equal((await command('playlist.duplicate',{name:'Copie'})).status,200);
  const duplicate=(await state()).playlists.find(list=>list.name==='Copie');
  await command('playlist.select',{playlistId:duplicate.id});
  assert.equal((await command('playlist.delete',{playlistId:duplicate.id})).status,200);
  assert.equal((await state()).selectedPlaylistId,defaultId);
  assert.equal((await command('playlist.delete',{playlistId:defaultId})).status,409);
  async function top(type,fields){
    const r=await (await get('/api/v2/rundown')).json();
    return post('/api/v2/rundown/commands',{type,...fields,sessionId:r.sessionId,epoch:r.epoch,requestId:crypto.randomUUID()});
  }
  const added=await (await top('add',{kind:'video',targetId:asset.id})).json();
  const retract=(expectedOccurrences=2)=>command('asset.remove',{assetId:asset.id,expectedOccurrences});
  assert.match((await (await retract()).json()).error,/conducteur mixte/);
  await top('remove',{id:added.rundown.entries[0].id});
  const regie=async selection=>{
    const r=await (await get('/api/v2/production')).json();
    return post('/api/v2/production',{type:'stinger.rule',scope:'project',direction:'in',selection,sessionId:r.sessionId,requestId:crypto.randomUUID()});
  };
  assert.equal((await regie({assetId:asset.id,cutMs:1})).status,200);
  assert.match((await (await retract()).json()).error,/stinger/);
  await regie(null);
  server.playout.attachDecoder(()=>{});
  assert.equal((await command('playout.cueNext',{assetId:asset.id,expectedNextId:null})).status,200);
  assert.match((await (await retract()).json()).error,/clip suivant/);
  const nextId=(await state()).nextCue.id;
  assert.equal((await command('playout.cancelNext',{nextId})).status,200);
  assert.equal((await command('playout.cue',{assetId:asset.id})).status,200);
  assert.match((await (await retract()).json()).error,/Arrête et libère/);
  await command('playout.stop');
  assert.equal((await retract(1)).status,409);
  assert.deepEqual((await state()).playlist,[asset.id,asset.id]);
  assert.equal((await retract()).status,200);
  assert.deepEqual((await state()).assets,[]);
  assert.deepEqual((await state()).playlist,[]);
  assert.equal((await get(asset.url)).status,404);
  assert.deepEqual(await fs.readFile(server.playout.library.file(asset)),media);
  assert.equal((await upload()).id,asset.id);
});

test('inactive graphic media can be withdrawn from the catalog without breaking archived images',async t=>{
  const {get,post}=await app(t);
  const png=await fs.readFile(path.join(__dirname,'../examples/Mire-alpha-1080.png'));
  const upload=()=>post('/api/media',png,'image/png');
  const {name,url}=await (await upload()).json();
  const items=async()=>await (await get('/api/media-library')).json();
  const withdrawal=()=>post('/api/media-library/remove',{name});
  const added=await (await post('/api/action',{type:'batchAdd',cues:[{type:'image',media:name}]})).json();
  assert.equal((await withdrawal()).status,409);
  assert.equal((await post('/api/action',{type:'remove',id:added.selectedId})).status,200);
  assert.equal((await withdrawal()).status,200);
  assert.ok(!(await items()).some(item=>item.name===name));
  assert.equal((await get(url)).status,200);
  assert.equal((await upload()).status,200);
  assert.ok((await items()).some(item=>item.name===name));
});

test('library HTTP serves immutable asset ranges and refuses GO from absent, stale or counterfeit decoders', async t=>{
  const {upload,get,post,command,state,server}=await app(t);
  const asset=await upload();
  assert.equal((await upload()).id,asset.id);
  assert.equal((await state()).assets.length,1);
  const range=await fetch((await get('/api/v2/state')).url.replace('/api/v2/state',asset.url),{headers:{Range:'bytes=4-7'}});
  assert.equal(range.status,206);
  assert.equal(range.headers.get('Content-Type'),'video/mp4');
  assert.equal(await range.text(),'ftyp');
  const malformed=await post('/api/v2/assets?name=Faux',Buffer.from('bad'),'video/mp4');
  assert.equal(malformed.status,422);
  assert.equal((await command('playout.cue',{assetId:asset.id})).status,503);
  assert.equal((await post('/api/v2/commands',{type:'ready'})).status,400);
  const sent=[];
  const owner=server.playout.attachDecoder(m=>sent.push(m));
  assert.equal((await command('playout.cue',{assetId:asset.id})).status,200);
  assert.equal((await post('/api/import',server.state.project)).status,400);
  assert.equal((await command('playout.take')).status,409);
  assert.equal((await get('/api/v2/playout/preview.png?generation=-1')).status,409);
  const msg=sent[0];
  assert.ok(owner.report({...msg,type:'ready',positionMs:0,framePtsMs:0,width:16,height:16,durationMs:1000}));
  const key=crypto.randomUUID();
  await Promise.all([command('playout.take',{requestId:key}),command('playout.take',{requestId:key})]);
  assert.equal(sent.filter(m=>m.type==='play').length,1);
  assert.equal((await (await get('/api/v2/commands/'+key)).json()).state,'completed');
  assert.equal((await (await get('/api/state')).json()).playout.state,'Starting');
  assert.equal((await command('playout.stop')).status,200);
  assert.equal((await post('/api/import',server.state.project)).status,200);
});

test('V2 archive restores all assets and playlists into a blank profile; corruption and live restoration leave the catalogue untouched',async t=>{
  const a=await app(t), b=await app(t);
  const asset=await a.upload();
  const layerPolicies=['keep','hide','remove','keep','hide','keep','keep','keep'];
  assert.equal((await a.command('playout.configure',{assetId:asset.id,layerPolicies:['hide']})).status,422);
  assert.equal(asset.fadeInMs,0); assert.equal(asset.fadeOutMs,0);
  for(const ms of [-1,0.5,661]) assert.equal((await a.command('playout.configure',{assetId:asset.id,inMs:40,outMs:700,fadeInMs:ms})).status,422);
  assert.equal((await a.command('playout.configure',{assetId:asset.id,inMs:40,outMs:700,hold:false,fadeInMs:240,fadeOutMs:180,layerPolicies})).status,200);
  await a.command('playlist.set',{expectedIds:[],ids:[asset.id,asset.id]});
  const source=await a.state();
  const bytes=Buffer.from(await (await a.get('/api/v2/archive')).arrayBuffer());
  const before=await b.state(),broken=Buffer.from(bytes);
  broken[broken.length-1]^=1;
  for(const payload of [broken, bytes.subarray(0,bytes.length-1),Buffer.concat([bytes,Buffer.from('tail')])]){
    assert.equal((await b.post('/api/v2/archive',payload,'application/octet-stream')).status,422);
    assert.deepEqual((await b.state()).assets,before.assets);
  }
  assert.equal((await b.post('/api/v2/archive',bytes,'application/octet-stream')).status,200);
  const restored=await b.state();
  assert.deepEqual(restored.assets[0].layerPolicies,layerPolicies);
  assert.equal(restored.assets[0].fadeInMs,240);assert.equal(restored.assets[0].fadeOutMs,180);
  assert.deepEqual(restored.assets,source.assets);assert.deepEqual(restored.playlists,source.playlists);
  assert.equal(restored.state,'Idle');
  assert.deepEqual(Buffer.from(await (await b.get(asset.url)).arrayBuffer()),media);
  const sent=[];
  b.server.playout.attachDecoder(m=>sent.push(m));
  await b.command('playout.cue',{assetId:asset.id});
  assert.equal((await b.post('/api/v2/archive',bytes,'application/octet-stream')).status,409);
  assert.equal((await b.state()).state,'Preparing');
});

test('catalog metadata, filing and exact relink preserve a duplicated playlist through a portable archive', async t=>{
  const {server,post,get,command,state}=await app(t);
  const original=await fs.readFile(path.join(__dirname,'../examples/Stinger-diagonale-25p.webm'));
  const upload=await post('/api/v2/assets?name=Stinger.webm',original,'video/webm');
  assert.equal(upload.status,201);
  const {asset}=await upload.json();
  const description=await (await get(asset.url+'/metadata')).json();
  assert.deepEqual(description,{codec:'V_VP9',width:320,height:180,nominalFps:25,audio:[],durationMs:1720});
  assert.equal((await command('asset.organize',{assetId:asset.id,folder:'Show 1',category:'Transitions'})).status,200);
  assert.equal((await command('playlist.set',{expectedIds:[],ids:[asset.id,asset.id]})).status,200);
  assert.equal((await command('playlist.group',{group:'Sport'})).status,200);
  assert.equal((await command('playlist.duplicate',{name:'Finale'})).status,200);
  const stored=await state();
  const copy=stored.playlists.find(p=>p.name==='Finale');
  assert.notEqual(copy.id,'default');
  assert.deepEqual(copy.ids,[asset.id,asset.id]); assert.equal(copy.group,'Sport');
  assert.equal(stored.selectedPlaylistId,'default'); assert.equal(stored.state,'Idle');
  const archive=Buffer.from(await (await get('/api/v2/archive')).arrayBuffer());
  const file=server.playout.library.file(asset);
  await fs.unlink(file);
  assert.equal((await get(asset.url+'/metadata')).status,422);
  const relink='/api/v2/assets?name=Copie.webm&replace='+asset.id;
  const corrupt=Buffer.from(original);corrupt[corrupt.length-1]^=1;
  assert.equal((await post(relink,corrupt,'video/webm')).status,422);
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  assert.equal((await post(relink,original,'video/webm')).status,201);
  assert.equal((await state()).assets.length,1);
  assert.equal((await command('asset.organize',{assetId:asset.id,folder:'',category:''})).status,200);
  assert.equal((await post('/api/v2/archive',archive,'application/octet-stream')).status,200);
  const restored=await state();
  assert.equal(restored.assets[0].folder,'Show 1'); assert.equal(restored.assets[0].category,'Transitions');
  assert.deepEqual(restored.playlists,stored.playlists); assert.equal(restored.firstFrameReady,false);
});
