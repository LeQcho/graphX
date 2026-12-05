'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {createAtemCut}=require('../app/atem-cut.cjs');
const profile={address:'192.0.2.2',uniqueId:'test-id',model:'Example',me:1,
  graphxDSK:{number:2,fill:3,key:4,preMultiplied:true,clip:0,gain:1,inverse:false},replayDSK:{number:1,fill:1,key:2}};
const intent=()=>({transactionId:randomUUID(),expectedProgram:1,expectedPreview:5,expiresAtMs:Date.now()+4500});

async function fixture(t,run){
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-cut-'));
  t.after(()=>fs.rm(dataDir,{recursive:true,force:true}));
  return {dataDir,mk:()=>createAtemCut({dataDir,profile,binary:'/unused',run})};
}

test('rehearsal CUT uses one write across duplicate requests and survives restart',async t=>{
  let writes=0, resume;
  const started=Promise.withResolvers();
  const {mk,dataDir}=await fixture(t,async()=>{
    writes++; started.resolve();
    await new Promise(resolve=>{resume=resolve;});
    return {state:'confirmed',program:5,preview:1};
  });
  const a=mk(),request=intent();
  const first=a.execute(request),dup=a.execute(request);
  await started.promise;
  assert.equal((await fs.readdir(path.join(dataDir,'atem-rehearsal'))).length,2);
  await assert.rejects(mk().execute(intent()),/en cours/);
  resume(); assert.deepEqual(await first,await dup);
  assert.equal((await mk().execute(request)).state,'confirmed');
  await assert.rejects(mk().execute({...request,expectedPreview:8}),/autre intention/);
  assert.equal(writes,1);
});

test('missing confirmation keeps durable inhibit; refusal before writing allows a new explicit intention',async t=>{
  let calls=0;
  const {mk}=await fixture(t,async()=>++calls===1?{state:'rejected',reason:'Preview'}:{state:'confirmed',program:7,preview:2});
  const first=intent(),second=intent();
  assert.equal((await mk().execute(first)).state,'rejected');
  assert.equal((await mk().execute(second)).state,'unknown');
  assert.equal((await mk().execute(second)).state,'unknown');
  await assert.rejects(mk().execute(intent()),/incertain/);
  assert.equal(calls,2);
});

test('expired, same-bus or incomplete rehearsal profiles never invoke the SDK',async t=>{
  let calls=0;
  const {mk}=await fixture(t,async()=>{calls++;});
  await assert.rejects(mk().execute({...intent(),expiresAtMs:Date.now()-1}),/expirée/);
  assert.throws(()=>mk().execute({...intent(),expectedPreview:1}),/Programme/);
  assert.throws(()=>createAtemCut({profile:{...profile,uniqueId:''}}),/Identité/);
  assert.equal(calls,0);
});
