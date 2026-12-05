'use strict';

const {BrowserWindow}=require('electron');
const {setTimeout:delay}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');

async function waitFor(fn,message) {
  const end=performance.now()+8000;
  while(performance.now()<end){const result=await fn();if(result)return result;await delay(35);}
  assert.fail(message);
}
function digest(part){return createHash('sha256').update(part).digest('hex');}
async function checkStudioTemplates({server,url,getImage,action}) {
  const studio=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,sandbox:true}});
  const run=script=>studio.webContents.executeJavaScript(script);
  try{
    await action({type:'clear'});
    await studio.loadURL(url);
    await waitFor(()=>run("!!document.querySelector('[data-field=label]')"),'Inspecteur du Studio indisponible');
    await run("document.querySelector('#nav-templates').click()");
    await waitFor(()=>run("document.querySelector('#template-choice')?.value==='sport-tableau-match'"),'Modèle sport indisponible dans le Studio');
    await run(`const nameEl=[...document.querySelectorAll('#template-fields label')].find(l=>l.textContent.includes('Présentation · Texte principal')).querySelector('input');
      nameEl.value='Titre de recette';document.querySelector('#template-instance').requestSubmit()`);
    await waitFor(()=>server.state.project.cues.some(c=>c.title==='Titre de recette'),'La copie typée du Studio est absente');
    assert.equal(server.state.live.length,0);
    const title=server.state.project.cues.find(c=>c.title==='Titre de recette');
    const scene=server.state.project.cues.find(c=>c.type==='scene'&&c.sceneCueIds.includes(title.id));
    await action({type:'go',id:scene.id});
    assert.equal(server.state.live.length,4);
    function hasPixels(buffer,x,y,w,h){
      for(let j=y;j<y+h;j+=3)for(let i=x;i<x+w;i+=3)if(buffer[(j*1920+i)*4+3]>100)return true;
      return false;
    }
    const zones=[[1450,0,470,220],[0,50,1000,130],[0,205,600,190],[0,750,1400,320]];
    let previous='',since=0;
    const buffer=await waitFor(()=>{
      const current=getImage()?.toBitmap();
      if(!current || !zones.every(zone=>hasPixels(current,...zone)))return;
      const fingerprint=digest(current);
      if(fingerprint!==previous){previous=fingerprint;since=performance.now();return;}
      if(performance.now()-since>=150)return current;
    },'La sortie HD doit montrer simultanément le logo, le score, le chronomètre et le titre après leurs animations.');
    const half=1920*540*4,top=digest(buffer.subarray(0,half)),lower=digest(buffer.subarray(half));
    const instances=server.state.live.map(i=>[i.key,i.enteredAt]);
    await action({type:'edit',id:title.id,patch:{title:'Correction au programme'}});
    await delay(150);
    assert.equal(digest(getImage().toBitmap().subarray(half)),lower);
    await action({type:'updateLive',id:title.id});
    await waitFor(()=>digest(getImage().toBitmap().subarray(half))!==lower,'Les pixels du titre corrigé restent identiques');
    assert.equal(digest(getImage().toBitmap().subarray(0,half)),top);
    assert.deepEqual(server.state.live.map(i=>[i.key,i.enteredAt]),instances);
  } finally {studio.destroy();await action({type:'clear'});}
}
module.exports={checkStudioTemplates};
