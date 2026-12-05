'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {createReadStream} = require('node:fs');
const {createHash,randomUUID} = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const {Storage} = require('../app/storage.cjs');
const {importArchive} = require('../app/archive.cjs');
const {createPlayout} = require('../app/playout.cjs');
const {createServer} = require('../app/server.cjs');
const {createGraphicTemplates} = require('../app/graphic-templates.cjs');
const {exportShow,restoreShow} = require('../scripts/show-archive.cjs');

const sourceFile = (...parts) => path.join(__dirname,...parts);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function fixture(t){
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-show-'));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const root=path.join(tmp,'spectacle');
  const storage=new Storage(root);
  const p=await importArchive(createReadStream(sourceFile('fixtures/v1/media.graphx')),root);
  p.settings.deviceId='un-port-du-banc';
  storage.save(p);
  const graphics=createGraphicTemplates(root);
  const tmpl=await graphics.capture(p,{projectId:p.id,cueId:p.cues.find(c=>c.type==='image').id,
    name:'Carton portable',category:'Essai'});await graphics.close();
  const deck=createPlayout({dataDir:root,changed(){},record(){}});
  const film=await fs.readFile(sourceFile('fixtures/playout/noir-rouge-son.mp4'));
  const {Readable}=require('node:stream');
  const asset=await deck.import(Readable.from([film]),'video/mp4','Sujet terrain.mp4',film.length);
  const command=(type,params)=>deck.command({type,sessionId:deck.snapshot().sessionId,generation:deck.snapshot().generation,
    requestId:randomUUID(),...params});
  await command('playlist.set',{playlistId:'default',expectedIds:[],ids:[asset.id]});
  await command('playout.configure',{assetId:asset.id,inMs:40,outMs:900,hold:true,clipGain:.5,fadeInMs:100,fadeOutMs:180});
  await deck.close();
  const rows=[{id:'graphic',kind:'graphic',targetId:p.cues[0].id,projectId:p.id,label:'Ouverture',notes:'Accord réalisation',skip:false},
    {id:'video',kind:'video',targetId:asset.id,projectId:null,label:'Sujet',notes:'',skip:false},
    {id:'segment',kind:'group',targetId:null,projectId:null,label:'Deuxième partie',notes:'',skip:false},
    {id:'entree',kind:'transition.in',targetId:asset.id,projectId:null,label:'Départ habillé',notes:'Top éditorial',skip:false,group:'Sport',plannedMs:12000},
    {id:'retour',kind:'transition.out',targetId:null,projectId:null,label:'Retour au direct',notes:'',skip:false},
    {id:'silence',kind:'audio',targetId:'mute',projectId:null,label:'Couper le son',notes:'',skip:false},
    {id:'repere',kind:'action',targetId:'marker',projectId:null,label:'Relevé de conduite',notes:'',skip:false}];
  await fs.writeFile(path.join(root,'rundown-v2.json'),JSON.stringify({version:1,entries:rows}));
  await fs.writeFile(path.join(root,'production-v2.json'),JSON.stringify({mode:'C',clipInput:20,returnMode:'fixed',returnInput:41,autoReturn:true,entryAsset:asset.id,entryCutMs:120}));
  for(const name of ['audio-routes-v2.json','Secrets','events.jsonl','autorisation-atem.json']) await fs.writeFile(path.join(root,name),'secret-fixture');
  return {tmp,root,p,asset,rows,tmpl,film};
}

test('complete show restores real V1 media, playout, templates and mixed rows on an isolated idle profile',async t=>{
  const {tmp,root,p,asset,rows,tmpl,film}=await fixture(t);
  const archive=path.join(tmp,'show.gxshow'),restored=path.join(tmp,'restored');
  const first=await exportShow(root,archive);
  assert.equal(first.modeles,1);assert.equal(first.graphiques,6);
  assert.deepEqual(await restoreShow(archive,restored),first);
  const saved=JSON.parse(await fs.readFile(path.join(restored,'project.json')));
  assert.equal(saved.settings.deviceId,'');assert.equal(saved.id,p.id);
  for(const name of await fs.readdir(path.join(restored,'media'))){
    assert.equal(sha(await fs.readFile(path.join(restored,'media',name))),name.split('.')[0]);
  }
  assert.equal(sha(await fs.readFile(path.join(restored,'playout',asset.id+'.mp4'))),sha(film));
  for(const file of ['audio-routes-v2.json','Secrets','events.jsonl','autorisation-atem.json','production-v2.json']){
    await assert.rejects(fs.stat(path.join(restored,file)),{code:'ENOENT'});
  }
  assert.equal((await fs.readFile(archive)).includes(Buffer.from('secret-fixture')),false);
  const server=createServer({dataDir:restored});const url=await server.listen();
  try{
    const s=server.snapshot();assert.deepEqual(s.live,[]);assert.equal(s.playout.state,'Idle');assert.equal(s.playout.audio.muted,true);
    assert.deepEqual(s.rundown.entries,rows);assert.equal(s.rundown.armedId,null);
    assert.equal(s.status.output.running,false);assert.equal(server.production.snapshot().mode,'A');
    assert.equal(server.production.snapshot().profile.returnMode,'preview');assert.equal(server.production.snapshot().profile.returnInput,null);
    assert.equal(s.playout.assets[0].clipGain,.5);assert.equal(s.playout.assets[0].inMs,40);
    assert.equal(s.playout.assets[0].fadeInMs,100);assert.equal(s.playout.assets[0].fadeOutMs,180);
    assert.deepEqual(s.playout.playlist,[asset.id]);assert.equal(server.production.snapshot().profile.entryAsset,asset.id);
    assert.equal((await (await fetch(url+'/api/v2/templates')).json()).some(x=>x.id===tmpl.id),true);
    const old=await fetch(url+'/api/archive');assert.equal(old.status,200);
    assert.equal(Buffer.from(await old.arrayBuffer()).subarray(0,8).toString(),'GRAPHX2\n');
  }finally{await server.close();}
});

test('damaged show and occupied destination preserve existing user data and leave no partial restore',async t=>{
  const {tmp,root}=await fixture(t),archive=path.join(tmp,'good.gxshow');
  await exportShow(root,archive);
  const valid=await fs.readFile(archive),bad=path.join(tmp,'damaged.gxshow'),dest=path.join(tmp,'destination');
  for(const offset of [26,valid.length-1]){
    const bytes=Buffer.from(valid);bytes[offset]^=0xff;await fs.writeFile(bad,bytes);
    await assert.rejects(restoreShow(bad,dest),/Empreinte|altéré/);
    await assert.rejects(fs.stat(dest),{code:'ENOENT'});
    assert.equal((await fs.readdir(tmp)).some(x=>x.startsWith('.gxrestore-')),false);
  }
  await fs.mkdir(dest);await fs.writeFile(path.join(dest,'témoin'),'conserver');
  await assert.rejects(restoreShow(archive,dest),/existe déjà/);
  assert.equal(await fs.readFile(path.join(dest,'témoin'),'utf8'),'conserver');
  await assert.rejects(exportShow(root,archive),/existe déjà/);
  assert.deepEqual(await fs.readFile(archive),valid);
});
