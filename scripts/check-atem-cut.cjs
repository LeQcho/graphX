'use strict';

// Offline qualification only: this command cannot open an ATEM connection.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const binary=path.resolve(__dirname,'../build/graphx-atem-cut');
const profile={address:'192.0.2.2',uniqueId:'offline-sample',model:'SDK fixture',me:1,
  graphxDSK:{number:2,fill:3,key:4,preMultiplied:true,clip:0,gain:1,inverse:false},
  replayDSK:{number:1,fill:1,key:2}};
const key={fill:3,key:4,preMultiplied:true,clip:0,gain:1,inverse:false,tie:false,moving:false,onAir:true,masked:false};
const observed={address:profile.address,uniqueId:profile.uniqueId,model:profile.model,program:1,preview:5,
  transitioning:false,fadeToBlack:false,previewTransition:false,backgroundOnly:true,dsks:[{...key,fill:1,key:2},key]};
const results={};
function check(name,change,state='rejected') {
  const request={profile,observed:structuredClone(observed),expectedProgram:1,expectedPreview:5,expiresAtMs:Date.now()+3000};
  change(request);
  const out=JSON.parse(execFileSync(binary,['--check-guards'],{input:JSON.stringify(request),encoding:'utf8'}));
  assert.equal(out.state,state,name);
  results[name]=out.state;
}
check('Replay actif indépendant',()=>{},'eligible');
for(const [field,value] of Object.entries({address:'192.0.2.3',uniqueId:'different',model:'different',program:2,preview:6,backgroundOnly:false,
  transitioning:true,fadeToBlack:true,previewTransition:true})) check(field,r=>{r.observed[field]=value;});
for(const [field,value] of Object.entries({fill:7,key:8,onAir:false,masked:true,preMultiplied:false,clip:0.1,gain:0.8,inverse:true})) {
  check('DSK GraphX '+field,r=>{r.observed.dsks[1][field]=value;});
}
for(const [field,value] of Object.entries({fill:3,key:4,tie:true,moving:true})) check('DSK Replay '+field,r=>{r.observed.dsks[0][field]=value;});
check('Autre DSK lié',r=>r.observed.dsks.push({...key,tie:true}));
check('DSK manquant',r=>r.observed.dsks.pop());
check('Fenêtre expirée',r=>{r.expiresAtMs=Date.now()-1;});
console.log(JSON.stringify({result:'PASS',source:'Instantanés synthétiques soumis au même prédicat que le helper SDK.',
  mode:'--check-guards',callsToPerformCut:0,helperSHA256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),
  count:Object.keys(results).length,results},null,2));
