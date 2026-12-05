'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {editRule, resolved} = require('../app/stinger-rules.cjs');
const {validate} = require('../app/playout-library.cjs');

const clip='a'.repeat(64), stinger='b'.repeat(64);
function makeIndex() {
  const assets=[clip,stinger].map((id,i)=>({id,name:'Média '+i,mime:i?'video/quicktime':'video/mp4',bytes:12}));
  return {version:1,assets,playlists:[{id:'show',name:'Show',ids:[clip],mode:'manual'}],selectedPlaylistId:'show'};
}
const state = {assetId:clip,selectedPlaylistId:'show'};
const fallback = {entryAsset:'',entryCutMs:0,exitAsset:'',exitCutMs:0};

test('une règle de clip peut désactiver la transition de playlist indépendamment du retour',()=>{
  const index=makeIndex();
  editRule(index,{scope:'project',direction:'in',selection:{assetId:stinger,cutMs:450}});
  editRule(index,{scope:'project',direction:'out',selection:{assetId:stinger,cutMs:640}});
  editRule(index,{scope:'playlist',target:'show',direction:'in',selection:{assetId:stinger,startMs:120,cutMs:400,endMs:720}});
  assert.equal(resolved(index.stingerRules,state,'in',fallback).startMs,120);
  editRule(index,{scope:'clip',target:clip,direction:'in',selection:{assetId:''}});
  assert.equal(resolved(index.stingerRules,state,'in',fallback).assetId,'');
  assert.equal(resolved(index.stingerRules,state,'out',fallback).cutMs,640);
  editRule(index,{scope:'clip',target:clip,direction:'in',selection:null});
  assert.equal(resolved(index.stingerRules,state,'in',fallback).cutMs,400);
  editRule(index,{scope:'playlist',target:'show',direction:'in',selection:null});
  assert.equal(resolved(index.stingerRules,state,'in',fallback).cutMs,450);
  assert.deepEqual(validate(JSON.parse(JSON.stringify(index))).stingerRules,index.stingerRules);
});

test('bornes de stinger, identifiants, édition périmée et ancien format',()=>{
  const index=makeIndex();
  assert.ok(!Object.hasOwn(validate(index),'stingerRules'));
  const edit={scope:'clip',target:clip,direction:'in',selection:{assetId:stinger,startMs:250,cutMs:350,endMs:500}};
  editRule(index,{...edit,previous:null});
  assert.throws(()=>editRule(index,{...edit,previous:null}),/modifiée/);
  assert.throws(()=>editRule(index,{...edit,selection:{assetId:stinger,cutMs:400,endMs:400}}),/IN/);
  assert.throws(()=>editRule(index,{...edit,target:'__proto__'}),/inconnue/);
  const old=structuredClone(index);old.assets=old.assets.filter(a=>a.id!==stinger);
  assert.throws(()=>validate(old),/absent/);
});
