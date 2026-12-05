'use strict';

const {app,BrowserWindow}=require('electron');
const http=require('node:http'),path=require('node:path'),os=require('node:os');
const fs=require('node:fs/promises'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {createState,cue,act,validateProject}=require('../app/model.cjs');
const {createServer}=require('../app/server.cjs');
const root=path.join(__dirname,'..');
const profile=require('node:fs').mkdtempSync(path.join(os.tmpdir(),'graphx-motion-'));
app.setPath('userData',profile);app.on('window-all-closed',()=>{});

async function checkPixels(fixtures) {
  const current=await import('/current/render.js'),legacy=await import('/v1/render.js');
  const frame=(renderer,item,now)=>{
    const canvas=new OffscreenCanvas(480,270);renderer.render(canvas,[item],now);
    return canvas.getContext('2d').getImageData(0,0,480,270).data;
  };
  const at=(rgba,x=10,y=30)=>Array.from(rgba.slice((y*480+x)*4,(y*480+x)*4+4));
  let comparisons=0;
  for(const cue of fixtures.legacy){
    const item={cue,enteredAt:1000,exitingAt:null,clockMs:1000,clockStartedAt:null,timerEndAt:15000,timerPausedAt:null};
    for(const now of [1040,1115,2000,3100]){
      if(now>3000)item.exitingAt=3000;
      const a=frame(current,item,now),b=frame(legacy,item,now);
      if(a.some((v,i)=>v!==b[i]))throw Error('Différence V1 au pixel de '+cue.type+' à '+now+' ms.');
      comparisons++;
    }
  }
  const {item,old,updated,interrupted}=fixtures;
  const curveAlphas={};for(const curve of ['linear','ease-in','ease-out','ease-in-out']){
    const variant=structuredClone(item);variant.cue.motion.enter.curve=curve;
    curveAlphas[curve]=at(frame(current,variant,1500))[3];
  }
  const sliding=structuredClone(item);sliding.cue.motion.enter.effect='slide';
  const incomingSlide=frame(current,sliding,1500);let firstX=0;while(firstX<480&&at(incomingSlide,firstX,30)[3]===0)firstX++;
  const incoming=at(frame(current,item,1500));
  const outgoing=at(frame(current,{...item,exitingAt:5000},5150));
  const before=at(frame(current,old,4000));
  const midpoint=at(frame(current,updated,4500));
  const reedit=at(frame(current,interrupted,4500));
  const end=at(frame(current,interrupted,5600));
  return {comparisons,curveAlphas,slidingEdgeX:firstX,incoming,outgoing,before,midpoint,reedit,end};
}
async function verify(){
  const motion={enter:{effect:'fade',durationMs:2000,curve:'linear'},exit:{effect:'fade',durationMs:300,curve:'ease-in'},updateMs:1000};
  const c=cue('fullscreen',{title:'',subtitle:'',id:'fond',background:'#ff0000',accent:'#ff0000',textColor:'#ff0000',motion});
  const s=createState({schema:2,cues:[c]});act(s,{type:'go',id:c.id},1000);
  const item=structuredClone(s.live[0]);act(s,{type:'edit',id:c.id,patch:{background:'#0000ff',accent:'#0000ff',textColor:'#0000ff'}},4000);
  act(s,{type:'updateLive',id:c.id},4000);const updated=structuredClone(s.live[0]);
  act(s,{type:'edit',id:c.id,patch:{background:'#00ff00',accent:'#00ff00',textColor:'#00ff00'}},4500);
  act(s,{type:'updateLive',id:c.id},4500);const interrupted=structuredClone(s.live[0]);
  const legacy=validateProject(JSON.parse(await fs.readFile(path.join(root,'tests/fixtures/v1/schema1.graphx'),'utf8'))).cues;
  assert.ok(legacy.every(c=>!Object.hasOwn(c,'motion')));
  const files=new Map();for(const name of ['render.js','video.mjs','live-inputs.mjs','timecode.mjs']){
    files.set('/current/'+name,await fs.readFile(path.join(root,'web',name)));
    files.set('/v1/'+name,execFileSync('git',['show','v0.4.2:web/'+name],{cwd:root}));
  }
  const web=http.createServer((req,res)=>{if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<title>Recette graphique</title>');}
    if(!files.has(req.url)){res.writeHead(404);return res.end();}res.setHeader('Content-Type','text/javascript');res.end(files.get(req.url));});
  web.listen(0,'127.0.0.1');await once(web,'listening');
  const window=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});const studio=createServer({dataDir:path.join(profile,'graphx')});
  try{
    await window.loadURL('http://127.0.0.1:'+web.address().port);
    const pixels=await window.webContents.executeJavaScript('('+checkPixels.toString()+')('+JSON.stringify({legacy,item,old:item,updated,interrupted})+')');
    assert.ok(Math.abs(pixels.incoming[3]-64)<=1);assert.ok(Math.abs(pixels.outgoing[3]-223)<=1);
    for(const [key,value] of Object.entries({'linear':64,'ease-in':4,'ease-out':147,'ease-in-out':16}))assert.ok(Math.abs(pixels.curveAlphas[key]-value)<=1);
    assert.ok(pixels.slidingEdgeX>=8 && pixels.slidingEdgeX<=10);
    assert.deepEqual(pixels.before,[255,0,0,255]);assert.ok(pixels.midpoint.every((v,i)=>Math.abs(v-[128,0,128,255][i])<=1));
    assert.deepEqual(pixels.reedit,pixels.midpoint);assert.deepEqual(pixels.end,[0,255,0,255]);
    const url=await studio.listen();await window.loadURL(url);const dom=code=>window.webContents.executeJavaScript(code);
    await dom(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#graphic-motion')){clearInterval(t);resolve()}else if(++n>80){clearInterval(t);reject(Error('Inspecteur absent'))}},50)})`);
    await dom(`const f=document.querySelector('#graphic-motion');f.enterEffect.value='fade';f.enterMs.value=340;f.enterCurve.value='linear';f.exitEffect.value='slide';f.exitMs.value=570;f.exitCurve.value='ease-in-out';f.updateMs.value=240;f.requestSubmit()`);
    await dom(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#remove-motion')){clearInterval(t);resolve()}else if(++n>80){clearInterval(t);reject(Error('Paramètres non appliqués'))}},50)})`);
    const chosen=studio.state.project.cues.find(c=>c.id===studio.state.selectedId);assert.deepEqual(chosen.motion,{enter:{effect:'fade',durationMs:340,curve:'linear'},exit:{effect:'slide',durationMs:570,curve:'ease-in-out'},updateMs:240});
    await dom("document.querySelector('#remove-motion').click()");for(let i=0;i<80&&studio.state.project.cues.find(c=>c.id===chosen.id).motion;i++)await new Promise(r=>setTimeout(r,25));
    assert.equal(studio.state.project.cues.find(c=>c.id===chosen.id).motion,undefined);
    return {result:'PASS',runtime:'Electron '+process.versions.electron,reference:'v0.4.2',pixels,inspector:'Durées, effets et courbes distincts enregistrés, puis retour au mode historique.'};
  }finally{window.destroy();await studio.close();web.close();}
}
const watchdog=setTimeout(()=>app.exit(1),45000);
app.whenReady().then(verify).then(async r=>{console.log(JSON.stringify(r,null,2));if(process.env.GRAPHX_MOTION_REPORT)await fs.writeFile(process.env.GRAPHX_MOTION_REPORT,JSON.stringify(r,null,2)+'\n');app.exit(0)}).catch(e=>{console.error(e);app.exit(1)}).finally(()=>clearTimeout(watchdog));
