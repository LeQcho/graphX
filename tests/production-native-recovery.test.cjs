'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {EventEmitter}=require('node:events');

test('clean SDI keeps the scheduled picture over decoder reload and flushes embedded PCM on transport changes',async t=>{
  const ipc=new EventEmitter(),screen=new EventEmitter(),writes=[],pcm=[];
  let closed=0,adapter;
  const contents=()=>Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>false,send(){}});
  const deckWindow={webContents:contents(),isDestroyed:()=>false},graphicsWindow={webContents:contents(),isDestroyed:()=>false};
  const deck={sessionId:'fixture',generation:3,state:'Playing',audio:{deviceId:'graphx:embedded',muted:false,delayMs:0}};
  class Output {
    constructor(_,changed){this.changed=changed;}
    start(){this.running=true;this.changed({running:true});}
    frame(bytes){writes.push(bytes.toString());}
    pcm(data){pcm.push(data.length);}
    stop(){closed++;this.running=false;}
    checkHealth(){}
  }
  const original=Module.prototype.require;
  const interception=t.mock.method(Module.prototype,'require',function(id){
    if(id==='electron')return {ipcMain:ipc,app:{getAppMetrics:()=>[],getGPUFeatureStatus:()=>({})}};
    if(id==='./native.cjs')return {NativeOutput:Output};
    return original.call(this,id);
  });
  const {attachProductionNative}=require('../app/production-native.cjs');
  const production={attach(a){adapter=a;},decoderLost(){adapter.holdClean();return true;}};
  const server={production,state:{project:{settings:{deviceId:'g',fps:50}}},status:{output:{},
    hardware:{devices:[{id:'g',groupId:'one'},{id:'c',groupId:'two',cleanModes:[50]}]}},playout:{snapshot:()=>deck}};
  attachProductionNative({server,screen,deckWindow,graphicsWindow,graphicsOutput:{running:true}});
  interception.mock.restore();
  t.after(()=>adapter.close());
  adapter.startClean({deviceId:'c',fps:50,withAudio:true});
  const paint=value=>deckWindow.webContents.emit('paint',null,null,{getSize:()=>({width:1920,height:1080}),toBitmap:()=>Buffer.from(value)});
  paint('last program picture');
  adapter.transportChanged(deck);deck.state='Paused';adapter.transportChanged(deck);
  deck.state='Playing';adapter.transportChanged(deck);deck.audio.muted=true;adapter.transportChanged(deck);
  deck.audio.muted=false;deck.generation++;adapter.transportChanged(deck);
  assert.deepEqual(pcm,[0,0,0]);
  const packet=()=>ipc.emit('graphx:embedded-pcm',{sender:deckWindow.webContents,senderFrame:deckWindow.webContents.mainFrame},
    {sessionId:deck.sessionId,generation:deck.generation,pcm:new Uint8Array(4)});
  packet();assert.equal(pcm.at(-1),4);
  deckWindow.webContents.emit('render-process-gone');
  paint('empty decoder after reload');packet();
  assert.equal(closed,0);
  assert.deepEqual(writes,['last program picture']);
  assert.deepEqual(pcm,[0,0,0,4,0]);assert.equal(adapter.cleanSummary().holding,true);
  assert.equal(adapter.routeFacts().clean.running,false);
  await adapter.stopClean();assert.equal(closed,1);
});
