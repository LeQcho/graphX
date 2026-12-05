'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createServer } = require('../../../app/server.cjs');
const { GraphXClient } = require('../src/client');
const { playoutVariables, playoutDefinitions } = require('../src/playout');

async function waitFor(test) {
  const end = Date.now() + 5000;
  while (!test()) {
    if (Date.now() > end) throw Error('Timed out waiting for GraphX state');
    await delay(10);
  }
}

test('Companion and the HTTP operator share the cue generation and first-frame gate', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'graphx-companion-playout-'));
  const server = createServer({ dataDir });
  const url = await server.listen();
  const client = new GraphXClient({ port:Number(new URL(url).port) });
  t.after(async () => { client.stop(); await server.close(); await fs.rm(dataDir,{recursive:true,force:true}); });
  const sends = [];
  const decoder = server.playout.attachDecoder(m => sends.push(m));
  let lastError;
  const instance = { client, log(){}, setVariableValues(values){lastError = values.last_error;} };
  const { actions, feedbacks } = playoutDefinitions(instance, { dark:0,mint:1,amber:2,red:3 });
  const key = (operation, assetId = '@first') => actions.playoutTransport.callback({options:{operation,assetId}});
  client.start();
  await waitFor(() => client.online);
  assert.equal(playoutVariables(null).playout_ready, 0);
  assert.equal(feedbacks.playoutReady.callback(), false);

  const video = await fs.readFile(path.join(__dirname, '../../../tests/fixtures/playout/noir-rouge-son.mp4'));
  const result = await fetch(url + '/api/v2/assets?name=Novembre.mp4', { method:'POST', headers:{'Content-Type':'video/mp4'}, body:video });
  assert.equal(result.status, 201);
  const { asset } = await result.json();
  await waitFor(() => client.state.playout.assets.length === 1);
  await key('cue', asset.id);
  await waitFor(() => client.state.playout.state === 'Preparing');
  await key('take');
  assert.match(lastError, /première image/);
  assert.equal(sends.some(m => m.type === 'play'), false);
  assert.equal(feedbacks.playoutReady.callback(), false);
  const cue = sends.find(m => m.type === 'prepare');
  const ack = { type:'ready',generation:cue.generation,sessionId:cue.sessionId,positionMs:0,framePtsMs:0,
    frameEndMs:40,durationMs:1000,width:96,height:54 };
  decoder.report(ack);
  await waitFor(() => feedbacks.playoutReady.callback());
  assert.equal(playoutVariables(client.state.playout).playout_clip, 'Novembre.mp4');
  await Promise.all([key('take'),key('take')]);
  assert.equal(sends.filter(m => m.type === 'play').length,1);
  decoder.report({ ...ack, type:'playing',positionMs:0 });
  await waitFor(() => feedbacks.playoutPlaying.callback());
  assert.equal(feedbacks.playoutReady.callback(), false);
  assert.equal(server.state.live.length,0);
  const stale = { requestId:'old-go',sessionId:cue.sessionId,generation:cue.generation,type:'playout.take' };
  await key('stop');
  await waitFor(() => client.state.playout.state === 'Idle');
  await assert.rejects(client.request('/api/v2/commands', stale), /génération/);
  decoder.report(ack);
  assert.equal(feedbacks.playoutReady.callback(), false);
  client.stop();
  await key('take');
  assert.match(lastError, /indisponible/);
  assert.equal(sends.filter(m => m.type === 'play').length,1);
});

test('V1 and offline sessions have no video GO or misleading ready feedback', async () => {
  const state = { project:{ cues:[] } };
  let message;
  const instance = { client:{ online:true, state, request:() => assert.fail() }, log(){}, setVariableValues(v){message=v.last_error;} };
  const deck = playoutDefinitions(instance, { dark:0,mint:1,amber:2,red:3 });
  await deck.actions.playoutTransport.callback({options:{operation:'take'}});
  assert.match(message, /indisponible/);
  for (const f of Object.values(deck.feedbacks)) assert.equal(f.callback(), false);
});

test('mixed rundown GO from Companion keeps the armed row identity, session and epoch',async () => {
  const commands=[];
  const mixed={sessionId:'session',epoch:7,ready:true,armedId:'row-4',entries:[{id:'row-4',kind:'graphic',label:'Invité'}]};
  const client={online:true,state:{rundown:mixed},request:async(path,body)=>commands.push({path,body})};
  const instance={client,log(){},setVariableValues(){}};
  const defs=playoutDefinitions(instance,{dark:0,mint:1,amber:2,red:3});
  const press=()=>defs.actions.rundownMixed.callback({options:{operation:'go'}});
  assert.equal(playoutVariables(null,mixed).rundown_v2_armed,'Invité');
  assert.equal(defs.feedbacks.rundownMixedReady.callback(),true);
  await press();
  assert.equal(commands[0].path,'/api/v2/rundown/commands');
  assert.equal(commands[0].body.id,'row-4');assert.equal(commands[0].body.epoch,7);
  assert.equal(commands[0].body.sessionId,'session');
  mixed.ready=false;
  await press();assert.equal(commands.length,1);assert.equal(defs.feedbacks.rundownMixedReady.callback(),false);
});
