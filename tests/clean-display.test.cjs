'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

test('external display retains its last Program frame across SSE, decoder and hidden-bitmap losses',async t=>{
  let events,channel,leave,receiver,picture='black';
  const ctx={fillRect(){picture='black';},drawImage(bitmap){picture=bitmap.sample;}};
  const canvas={width:1920,height:1080,getContext:()=>ctx};
  const replacements={
    document:{querySelector:()=>canvas},
    window:{addEventListener:(_,fn)=>{leave=fn;}},
    EventSource:class{constructor(){events=this;}close(){}},
    BroadcastChannel:class{constructor(){channel=this;}postMessage(msg){if(msg.kind==='pull')receiver=msg.id;}close(){}}
  };
  for(const [key,value] of Object.entries(replacements)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key];});
  }
  try{
    await import('../web/clean-output.mjs');
    let seq=0;
    const frame=(sample,visible)=>channel.onmessage({data:{kind:'frame',targets:[receiver],at:++seq,visible,bitmap:{sample,close(){}}}});
    const state=(status,protectedEnd,decoderConnected=true)=>events.onmessage({
      data:JSON.stringify({state:status,protectedEnd,decoderConnected,hold:false})});
    state('Playing',true);frame('red',true);assert.equal(picture,'red');
    events.onerror();frame('lost',true);assert.equal(picture,'red');
    state('Error',true,false);frame('restarting',false);assert.equal(picture,'red');
    state('Ended',true);frame('empty',false);assert.equal(picture,'red');
    state('Idle',false);frame('obsolete',true);assert.equal(picture,'black');
  }finally{leave?.();}
});
