'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {PassThrough}=require('node:stream');
const {NativeOutput}=require('../app/native.cjs');

test('la trame taguée ne correspond qu’aux octets BGRA attendus; EOF invalide la confirmation',async()=>{
  const output=new NativeOutput('',()=>{}), chunks=[],sink=new PassThrough();
  sink.on('data',chunk=>chunks.push(chunk));
  output.child={stdin:sink};output.running=true;
  const frame=Buffer.alloc(1920*1080*4);
  const target=Buffer.from(frame);target[3]=255;
  const hash=createHash('sha256').update(target).digest('hex');
  const pending=output.waitForPixels(hash);
  output.frame(frame);await new Promise(r=>setImmediate(r));
  assert.equal(chunks[0].readUInt32LE(),0);
  assert.deepEqual(chunks[1],frame);
  output.frame(target);await new Promise(r=>setImmediate(r));
  assert.equal(chunks[2].readUInt32LE(),output.marker.id);assert.ok(output.marker.id>0);
  assert.deepEqual(chunks[3],target);
  output.cancelMarker();await assert.rejects(pending,/annulée/);
});

test('la confirmation de couverture du périphérique expire sans acquittement du SDK',async()=>{
  const output=new NativeOutput('',()=>{});output.running=true;
  await assert.rejects(output.waitForPixels('0'.repeat(64),10),/Aucune confirmation/);
  assert.equal(output.marker,null);
});

test('un callback de perte ou de retard révoque le marqueur même quand le compteur progresse',async()=>{
  const changes=[],output=new NativeOutput('',status=>changes.push(status));
  output.running=true;
  output.updateCounters({completed:50,dropped:0,late:0},1000);
  const marker=output.waitForPixels('a'.repeat(64));
  output.updateCounters({completed:100,dropped:1,late:2},2000);
  await assert.rejects(marker,/annulée/);
  assert.equal(changes.at(-1).error,true);
  await assert.rejects(output.waitForPixels('b'.repeat(64)),/perte/);
  output.updateCounters({completed:150,dropped:1,late:2},3500);
  assert.equal(changes.at(-1).error,true);
  output.updateCounters({completed:300,dropped:1,late:2},6000);
  assert.equal(changes.at(-1).error,false);
});
