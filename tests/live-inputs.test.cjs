'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {randomUUID} = require('node:crypto');
const {createLiveInputs} = require('../app/live-inputs.cjs');

test('one Studio owns a capture and a late output receives its answer', async()=>{
  const broker = createLiveInputs(()=>{}), id = randomUUID(), session = randomUUID();
  const studio = new EventEmitter(), response = new EventEmitter(), allowed = new Set([id]);
  const send = fields => broker.signal({id,...fields},allowed,response);
  broker.attach(session,studio);
  const {generation} = await send({type:'publish',session,label:'Retour vidéo'});
  assert.deepEqual(broker.snapshot(),{[id]:{generation,label:'Retour vidéo'}});
  let offer;
  studio.write = event => {offer=JSON.parse(event.split('\ndata: ')[1]);};
  const waiting = send({type:'offer',generation,sdp:'test offer'});
  await assert.rejects(send({type:'answer',session:randomUUID(),generation,ticket:offer.ticket,sdp:'other'}));
  await send({type:'answer',session,generation,ticket:offer.ticket,sdp:'test answer'});
  assert.deepEqual(await waiting,{sdp:'test answer'});
  const interrupted = send({type:'offer',generation,sdp:'second offer'});
  studio.emit('close');
  await assert.rejects(interrupted,/interrompue/);
  assert.deepEqual(broker.snapshot(),{});
  await assert.rejects(send({type:'offer',generation,sdp:'stale'}),/déconnectée/);
});
