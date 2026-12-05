'use strict';

const fs=require('node:fs/promises'), path=require('node:path'), os=require('node:os'), net=require('node:net');
const {spawn}=require('node:child_process'), {once}=require('node:events');
const {createHash}=require('node:crypto'), assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {GraphXClient}=require('../companion/companion-module-graphx-studio/src/client.js');
const {definitions}=require('../companion/companion-module-graphx-studio/src/definitions.js');

const root=path.join(__dirname,'..'), moduleDir=path.join(root,'companion/companion-module-graphx-studio');
async function waitFor(fn,why){const deadline=Date.now()+5500;while(Date.now()<deadline){const s=await fn();if(s)return s;await delay(12);}throw Error(why);}
async function freePort(){
  const s=net.createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const port=s.address().port;
  await new Promise(resolve=>s.close(resolve));return port;
}
const sha=b=>createHash('sha256').update(b).digest('hex');
async function stageFiles(folder){
  const ps=await fs.readFile(path.join(root,'scripts/package-windows.ps1'),'utf8');
  const mod=JSON.parse(await fs.readFile(path.join(moduleDir,'package.json'))), tgz='graphx-studio-'+mod.version+'.tgz';
  const entries=new Map();
  for(const entry of ps.matchAll(/Add-File \(Join-Path \$root '([^']+)'\) '([^']+)'/g)){
    entries.set(entry[2],path.join(root,entry[1]));
  }
  const modules=ps.match(/foreach \(\$name in (.*)\) \{\s+Add-File \(Join-Path \$root "app\/\$name.cjs"\) "app\/\$name.cjs"/);
  assert.ok(modules,'Liste des fichiers applicatifs du paquet Windows introuvable.');
  for(const [,name] of modules[1].matchAll(/'([^']+)'/g))entries.set('app/'+name+'.cjs',path.join(root,'app',name+'.cjs'));
  assert.ok(ps.includes("Get-ChildItem -File -LiteralPath (Join-Path $root 'web')"));
  for(const f of await fs.readdir(path.join(root,'web'),{withFileTypes:true}))if(f.isFile())entries.set('web/'+f.name,path.join(root,'web',f.name));
  assert.ok(ps.includes('Add-File (Join-Path $moduleDir $moduleName) "Tournoi/$moduleName"'));
  entries.set('Tournoi/'+tgz,path.join(moduleDir,tgz));
  for(const name of ['app/stinger-audio.cjs','app/qualified-atem.cjs','web/stinger-pcm.mjs'])assert.ok(entries.has(name),'Composant V2 absent du paquet : '+name);
  const hashes={};
  for(const [name,source] of entries){
    const target=path.join(folder,name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.copyFile(source,target);
    const bytes=await fs.readFile(target);assert.equal(sha(bytes),sha(await fs.readFile(source)));hashes[name]=sha(bytes);
  }
  // Include deferred imports even when the headless tournament path does not execute them.
  for(const [name] of entries) if(/\.(mjs|cjs)$/.test(name)) {
    const source=await fs.readFile(path.join(folder,name),'utf8');
    for(const [,dep] of source.matchAll(/(?:\brequire\(\s*|\bfrom\s+|\bimport\s*(?:\(\s*)?)['"](\.\.?\/[^'"]+)['"]/g)) {
      const file=path.posix.normalize(path.posix.join(path.posix.dirname(name),dep));
      assert.ok(entries.has(file),'Dépendance absente du paquet Windows : '+name+' → '+file);
    }
  }
  const manifest=Object.keys(hashes).sort().map(name=>[name,hashes[name]]);
  return {files:entries.size,sha256:sha(Buffer.from(JSON.stringify(manifest))),module:tgz,moduleSHA256:hashes['Tournoi/'+tgz]};
}
async function host(payload,profile,port,test){
  const env={...process.env,GRAPHX_NO_OPEN:'1',GRAPHX_DATA_DIR:profile,GRAPHX_PORT:String(port)};
  delete env.NODE_PATH;delete env.NODE_OPTIONS;
  if(process.versions.electron)env.ELECTRON_RUN_AS_NODE='1';
  const child=spawn(process.execPath,['app/windows-host.cjs'],{cwd:payload,env,stdio:['pipe','pipe','pipe']});
  let log='',errors='';child.stdout.on('data',data=>{log+=data;});child.stderr.on('data',data=>{errors+=data;});
  const result=once(child,'exit');const url='http://127.0.0.1:'+port;
  try {
    await waitFor(()=>{if(child.exitCode!==null)throw Error(errors||'Arrêt du moteur.');return log.includes('READY '+url+'\n');},'Hôte du paquet non prêt.');
    await test(url);
    child.stdin.end();const [code]=await result;assert.equal(code,0,errors);return log.trim().split('\n').map(l=>l.split(' ')[0]);
  } finally {if(child.exitCode===null && !child.signalCode)child.kill();}
}
async function full(extracted){
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'graphx-win-host-')), reference=path.join(tmp,'reference'), payload=extracted || reference, profile=path.join(tmp,'user');
  const checks=[], events=[];
  try{
    const archive=await stageFiles(reference), port=await freePort();
    if(extracted){
      async function inventory(directory){const paths=await fs.readdir(directory,{recursive:true});const list=[];
        for(const name of paths){if((await fs.lstat(path.join(directory,name))).isFile())list.push(name);}return list.sort();}
      const expected=await inventory(reference);
      assert.deepEqual(await inventory(payload),[...expected,'LICENSE-Node.txt','node.exe'].sort());
      for(const name of expected)assert.equal(sha(await fs.readFile(path.join(payload,name))),sha(await fs.readFile(path.join(reference,name))),name);
      checks.push('Ressource extraite du PE x64. Chaque fichier applicatif est identique à sa source et le runtime Windows et sa licence sont présents.');
    }
    const page=JSON.parse(await fs.readFile(path.join(payload,'Tournoi/graphX-BABY-FOOT-XL.companionconfig')));
    assert.equal(page.type,'page');
    const capture=async (url,route)=>{const response=await fetch(url+route);assert.equal(response.status,200,route);return response;};
    let witnessed;
    events.push(await host(payload,profile,port,async url=>{
      const s=await (await capture(url,'/api/state')).json();
      assert.equal(s.project.id,'tournoi-baby-foot');assert.equal(s.project.cues.length,6);assert.deepEqual(s.live,[]);
      assert.equal(s.status.mode,'web');assert.equal(s.status.output.running,false);assert.equal(s.playout.decoderConnected,false);
      checks.push('Lancement sur profil neuf, tournoi de six éléments, graphismes hors antenne et décodeur natif indisponible.');
      const home=await (await capture(url,'/')).text();
      for(const entry of ['/playout.html','/rundown.html','/production.html'])assert.ok(home.includes('href="'+entry+'"'),entry);
      const routes=['/engine.html','/','/playout.html','/rundown.html','/production.html','/obs.html'];
      for(const route of routes){
        const html=await (await capture(url,route)).text();
        if(route==='/engine.html')assert.match(html,/<a [^>]*href="\/"[^>]*>Ouvrir graphX Studio/);
        for(const [,ref] of html.matchAll(/(?:src|href)="([^"#?]+)"/g)){
          if(!ref.startsWith('/api/') && !ref.includes('://'))await capture(url,new URL(ref,url+route).pathname);
        }
      }
      checks.push('Les points d’entrée du lanceur Mac, du Studio, du lecteur, du conducteur mixte, de la régie et d’OBS servent leurs liens et ressources.');
      const client=new GraphXClient({port});
      try{
        client.start();await waitFor(()=>client.online,'SSE Companion indisponible.');
        let lastError='';
        const instance={client,label:'graphx',setActionDefinitions(){},setFeedbackDefinitions(){},setPresetDefinitions(){},setVariableDefinitions(){},
          setVariableValues(values){lastError=values.last_error;},log(){}};
        const defs=definitions(instance);
        const fire=(id,options)=>defs.actions[id].callback({options});
        await fire('graphic',{target:'match',operation:'go'});assert.equal(lastError,'');
        await waitFor(()=>client.state.live.length===2,'La scène du tournoi ne passe pas LIVE.');
        assert.ok(defs.feedbacks.onAir.callback({options:{target:'score-match'}}));
        const scoreBefore=client.state.live.find(entry=>entry.cue.id==='score-match').cue.scoreHome;
        await fire('score',{target:'score-match',side:'home',amount:1,liveOnly:true});assert.equal(lastError,'');
        await waitFor(()=>client.state.live.find(entry=>entry.cue.id==='score-match')?.cue.scoreHome===scoreBefore+1,'Point absent du tableau de score à l’antenne.');
        await fire('clear',{});await waitFor(()=>!client.state.live.length,'Retrait du tournoi absent.');
        await fire('playoutTransport',{operation:'take',assetId:'@first'});assert.match(lastError,/verrouillé/);
        await client.request('/api/action',{type:'rename',name:'Tournoi · répétition Windows V2'});
      }finally{client.stop();}
      const exportFile=await (await capture(url,'/api/archive')).arrayBuffer();
      const upload=await fetch(url+'/api/archive',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:exportFile});
      assert.equal(upload.status,200,await upload.text());
      witnessed=(await (await capture(url,'/api/state')).json()).project;
      checks.push('Companion sur SSE : scène match, feedback score, point et retrait. GO vidéo refusé. Archive du tournoi réimportée.');
    }));
    assert.deepEqual(events[0],['READY','LIVE','IDLE']);
    events.push(await host(payload,profile,port,async url=>{
      const s=await(await capture(url,'/api/state')).json();
      assert.deepEqual(s.project,witnessed);assert.deepEqual(s.live,[]);assert.equal(s.playout.state,'Idle');assert.equal(s.rundown.armedId,null);
    }));
    assert.deepEqual(events[1],['READY']);
    checks.push('Fermeture sur EOF avec code zéro puis relance : nom et projet restaurés, sorties au repos.');
    return {result:'PASS',runtime:process.version,platform:process.platform,arch:process.arch,companionPage:page.page.name,
      payload:archive,events,checks,limits:[extracted?'Le paquet extrait contient node.exe. Le test fonctionnel utilise le runtime Node macOS sur cette machine.':'Sur Darwin les fichiers Node.exe et LICENSE-Node.txt du runtime Windows sont remplacés pour cet essai par le processus Node macOS installé.',
        'Les boutons du vrai lanceur WinForms, le shell et le rendu DirectX restent à exercer sur Windows x64.']};
  }finally{await fs.rm(tmp,{recursive:true,force:true});}
}
module.exports={stageFiles,host,freePort};
if(require.main===module){
  const [mode,folder]=process.argv.slice(2);
  let run;
  if(mode==='--stage' && folder)run=stageFiles(folder);
  else if(mode==='--from-extracted' && folder)run=full(folder);
  else if(mode===undefined)run=full();
  else run=Promise.reject(Error('Usage : verify-windows-host.cjs [--stage dossier | --from-extracted dossier]'));
  run.then(result=>console.log(JSON.stringify(result,null,2))).catch(e=>{console.error(e);process.exitCode=1;});
}
