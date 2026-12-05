'use strict';

const {app,BrowserWindow}=require('electron');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {createServer}=require('../app/server.cjs');

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'graphx-conduite-studio-'));
app.setPath('userData',tmp);
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.on('window-all-closed',()=>{});
async function wait(check,message){
  const limit=Date.now()+6000;
  while(!await check()){if(Date.now()>limit)throw Error(message);await delay(20);}
}
async function run(){
  let slow=false;
  const server=createServer({dataDir:path.join(tmp,'spectacle'),onPrepare:async cues=>{
    if(slow)await delay(3400);
    return cues.map(cue=>({id:cue.id,state:'ready'}));
  }}),url=await server.listen();
  const window=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,sandbox:true}});
  const report={result:'PASS',electron:process.versions.electron,checks:[]};
  const query=script=>window.webContents.executeJavaScript(script);
  const state=()=>server.rundown.snapshot();
  const send=(type,fields)=>{const {sessionId,epoch}=state();return server.rundown.command({type,sessionId,epoch,requestId:randomUUID(),...fields});};
  const click=id=>query('document.getElementById('+JSON.stringify(id)+').click()');
  try{
    await send('add',{kind:'action',targetId:'marker',label:'Repère antenne',plannedMs:450});
    const p=server.state.project;
    await send('add',{kind:'graphic',projectId:p.id,targetId:p.cues[0].id,plannedMs:350});
    await send('add',{kind:'audio',targetId:'unmute'});
    await window.loadURL(url+'/rundown.html');
    await wait(()=>query("!document.getElementById('auto-arm').disabled"),'Armement indisponible.');
    await click('auto-arm');await wait(()=>state().automation.phase==='Armed','Mode automatique absent.');
    await delay(350);assert.equal(state().previous,null);
    await window.loadURL(url+'/rundown.html');await wait(()=>state().automation.phase==='Manual','Le rechargement a conservé le mode.');
    assert.equal(state().armedId,null);
    report.checks.push('Le rechargement du poste révoque le premier armement. Le moteur reste au repos.');
    await wait(()=>query("!document.getElementById('auto-arm').disabled"),'Réarmement indisponible.');
    await click('auto-arm');await wait(()=>query("!document.getElementById('go').disabled"),'Premier GO indisponible.');
    slow=true;await click('go');await wait(()=>state().marker?.label==='Repère antenne','Repère manuel absent.');
    assert.equal(server.state.live.length,0);
    await wait(()=>server.state.live.some(g=>g.cue.id===p.cues[0].id),'Le graphique attendu a manqué.');
    await wait(()=>query("document.getElementById('auto-status').textContent.includes('GO manuel')"),'Arrêt avant audio absent.');
    assert.equal(server.playout.snapshot().audio.muted,true);assert.equal(state().armedId,null);
    assert.equal(await query("document.getElementById('auto-arm').disabled"),true);
    report.checks.push('Le premier GO manuel lance le repère. Après les 450 ms prévues, la préparation graphique dure 3,4 s. Le poste confirme sa présence et le GO aboutit.');
    report.checks.push('Le top audio demande un GO manuel et le programme reste muet. Le graphique actif interdit tout nouvel armement automatique.');
    console.log(JSON.stringify(report,null,2));if(process.env.GRAPHX_RUNDOWN_REPORT)fs.writeFileSync(process.env.GRAPHX_RUNDOWN_REPORT,JSON.stringify(report,null,2)+'\n');
  }finally{window.destroy();await server.close();}
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
