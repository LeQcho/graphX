'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createServer } = require('../app/server.cjs');
const { openDeckOutput } = require('../app/deck-output.cjs');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'graphx-playout-studio-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.on('window-all-closed', () => {});
const deadline = setTimeout(() => { console.error('Délai de recette dépassé'); app.exit(1); }, 45000);

async function waitFor(predicate, message) {
  const end = Date.now() + 7000;
  while (!await predicate()) {
    if (Date.now() > end) throw Error(message);
    await delay(20);
  }
}

async function checkStudio() {
  let deck, studio, releaseReady;
  const server = createServer({ dataDir:path.join(profile,'graphx'),mode:'native',
    onPlayoutPreview:() => deck?.preview, onPlayoutFrame:() => deck?.image?.resize({width:480}).toPNG() });
  const url = await server.listen();
  // Hold a real decoder ACK to make the interval between loaded media and permission to GO deterministic.
  const attach = server.playout.attachDecoder;
  let holdAck = true;
  server.playout.attachDecoder = callback => {
    const handle = attach(callback);
    return { disconnect:() => handle.disconnect(), report:msg => {
      if (msg.type === 'ready' && holdAck) { releaseReady = () => handle.report(msg); return; }
      return handle.report(msg);
    }};
  };
  const checkpoints = [];
  try {
    deck = await openDeckOutput(server, url);
    studio = new BrowserWindow({ show:false, width:1280, height:800, webPreferences:{backgroundThrottling:false} });
    const page = studio.webContents;
    const run = script => page.executeJavaScript(script);
    const value = (id, property) => run('document.getElementById(' + JSON.stringify(id) + ').' + property);
    const click = id => run('document.getElementById(' + JSON.stringify(id) + ').click()');
    let opened = '';
    page.setWindowOpenHandler(details=>{opened=details.url;return {action:'deny'};});
    async function follow(base,destination) {
      opened='';
      const current=page.getURL();
      const selector=current===base+'/'?`[data-studio-route][href="${destination}"]`:`nav a[href="${destination}"]`;
      const navigation=new Promise(resolve=>page.once('did-finish-load',resolve));
      await run(`setTimeout(()=>document.querySelector(${JSON.stringify(selector)}).click(),0);true`);
      await navigation;
      assert.equal(page.getURL(),base+destination);
      assert.equal(opened,'','Une navigation standard a demandé un nouvel onglet.');
    }
    await studio.loadURL(url+'/engine.html');
    await run("document.querySelector('a.open').click()");
    await waitFor(()=>opened===url+'/', 'Lien du lanceur macOS vers le Studio incorrect.');
    await studio.loadURL(opened);
    await follow(url,'/production.html');
    assert.equal(await run("document.querySelector('h1').textContent"),'Régie');
    await waitFor(()=>value('connection','textContent').then(v=>v==='Moteur connecté'),'État Régie absent');
    await run("const mode=document.getElementById('mode');mode.value='C';mode.dispatchEvent(new Event('change'));const ret=document.getElementById('returnMode');ret.value='fixed';ret.dispatchEvent(new Event('change'));");
    assert.equal(await value('returnInput','required'),true);
    await run("document.getElementById('returnInput').value=7;document.getElementById('routing').requestSubmit()");
    await waitFor(()=>server.production.snapshot().profile.returnInput===7,'Destination prédéfinie ignorée.');
    await waitFor(()=>value('returnDestination','textContent').then(v=>v.includes('Source prédéfinie · entrée 7')),'Cible de retour non affichée.');
    await studio.reload();
    await waitFor(()=>value('returnMode','value').then(v=>v==='fixed').catch(()=>false),'Mode de retour non restauré dans la Régie.');
    assert.equal(await value('returnInput','value'),'7');
    await run("document.getElementById('mode').value='A';document.getElementById('routing').requestSubmit()");
    await waitFor(()=>server.production.snapshot().mode==='A','Mode graphique non restauré.');
    checkpoints.push('Régie en mode C. Destination prédéfinie entrée 7 enregistrée, affichée et retrouvée après rechargement.');
    await follow(url,'/');
    await run("document.getElementById('match-audio').open=true");
    const audioControl=await run(`(()=>{
      const button=document.querySelector('[data-audio-toggle]');
      button.scrollIntoView({block:'center'});
      const r=button.getBoundingClientRect();
      return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
    })()`);
    page.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...audioControl});
    page.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...audioControl});
    await waitFor(()=>run("document.querySelector('[data-audio-status]').textContent==='Actif sur ce poste'"),'Son du match non armé.');
    await run("document.querySelector('[data-studio-route][href=\"/production.html\"]').click()");
    await waitFor(()=>opened===url+'/production.html','Le son local doit conserver son onglet Graphics.');
    assert.equal(page.getURL(),url+'/');
    await run("document.querySelector('[data-audio-toggle]').click()");
    await follow(url,'/rundown.html');
    assert.equal(await run("document.querySelector('h1').textContent"),'Conducteur mixte');
    await follow(url,'/playout.html');
    checkpoints.push('Lanceur macOS → Studio. Navigation aller-retour entre les quatre postes dans le même onglet et conservation de Graphics dans un onglet séparé pendant le son local.');

    await waitFor(() => value('import','disabled').then(v => !v), 'Studio non connecté');
    const file = path.join(__dirname, 'fixtures/playout/noir-rouge-son.mp4');
    page.debugger.attach();
    const {root} = await page.debugger.sendCommand('DOM.getDocument');
    const {nodeId} = await page.debugger.sendCommand('DOM.querySelector', {nodeId:root.nodeId,selector:'#files'});
    await page.debugger.sendCommand('DOM.setFileInputFiles', {nodeId,files:[file]});
    await waitFor(() => value('selection','textContent').then(v => v.includes('noir-rouge')), 'Import du fichier par le Studio');
    await waitFor(() => value('cue','disabled').then(v => !v), 'Bouton CUE indisponible');
    assert.equal(await value('take','disabled'), true);
    await click('append');
    await waitFor(() => server.playout.snapshot().playlist.length === 1, 'Ajout en playlist');
    assert.equal(server.playout.snapshot().state, 'Idle');
    checkpoints.push('Import et ajout à la playlist depuis le Studio sans préparation ni diffusion.');
    await run("document.getElementById('catalog-inspector').open=true");
    await waitFor(()=>value('source-metadata','textContent').then(text=>text.includes('64 × 36') && text.includes('48') && text.includes('25')), 'Métadonnées du MP4 absentes');
    await waitFor(()=>value('source-thumbnail','naturalWidth').then(w=>w>0),'Vignette silencieuse absente');
    await run("document.getElementById('media-folder').value='Finale';document.getElementById('media-category').value='Entrées'");
    await click('file-media');
    await waitFor(()=>server.playout.snapshot().assets[0].category==='Entrées','Classement non sauvegardé');
    await run("document.getElementById('list-name').value='Répétition'");
    await waitFor(()=>value('duplicate-list','disabled').then(v=>!v),'Duplication indisponible');
    await click('duplicate-list');
    await waitFor(()=>server.playout.snapshot().playlists.some(p=>p.name==='Répétition' && p.ids.length===1),'Playlist non dupliquée');
    assert.equal(server.playout.snapshot().firstFrameReady,false);
    checkpoints.push('Source MP4 analysée et vignette privée, dossier et catégorie enregistrés, playlist dupliquée sans armer le GO.');
    await waitFor(() => value('cue','disabled').then(v => !v), 'Commande playlist inachevée');
    await run("document.getElementById('fade-in').value=120;document.getElementById('fade-out').value=180");
    await click('cue');
    await waitFor(()=>server.playout.snapshot().fadeInMs===120 && server.playout.snapshot().fadeOutMs===180,'Fondus du CUE ignorés par le poste.');
    await waitFor(() => releaseReady, 'Aucune première image décodée.');
    assert.equal(await value('take','disabled'), true);
    await click('take'); assert.equal(server.playout.snapshot().state, 'Preparing');
    assert.deepEqual(server.state.live, []);
    checkpoints.push('Image décodée, ACK en attente : GO verrouillé dans le Studio.');
    holdAck = false; releaseReady();
    await waitFor(() => value('take','disabled').then(v => !v), 'GO encore verrouillé après ACK');
    await waitFor(() => value('cue-frame','naturalWidth').then(w => w > 0), 'Miniature du CUE non décodée.');
    if (process.env.GRAPHX_STUDIO_CAPTURE) {
      fs.writeFileSync(process.env.GRAPHX_STUDIO_CAPTURE, (await page.capturePage()).toPNG());
    }
    const keyGo = () => {
      page.sendInputEvent({type:'keyDown',keyCode:'2',modifiers:['alt','shift']});
      page.sendInputEvent({type:'keyUp',keyCode:'2',modifiers:['alt','shift']});
    };
    await run("document.getElementById('filter').focus()");
    keyGo(); await delay(80);
    assert.equal(server.playout.snapshot().state,'Cued','Une saisie a déclenché le GO.');
    await run("document.getElementById('take').focus()");
    keyGo();
    await waitFor(() => value('pause','disabled').then(v => !v), 'Le lecteur ne joue pas.');
    await click('pause');
    await waitFor(() => value('phase','textContent').then(v => v === 'En pause'), 'Pause non confirmée.');
    assert.deepEqual(server.state.live, []);
    checkpoints.push('Image tenue visible, raccourci de GO inactif pendant la saisie puis accepté depuis le transport. Pause confirmée par le décodeur.');
    await run("document.getElementById('seek').value='0.5'");
    await click('seek-submit');
    await waitFor(() => server.playout.snapshot().state === 'Cued' && server.playout.snapshot().positionMs === 500, 'Positionnement non confirmé');
    await click('stop');
    await waitFor(() => value('phase','textContent').then(v => v === 'Au repos'), 'Le Stop ne revient pas au repos.');
    assert.equal(await value('take','disabled'),true);
    checkpoints.push('Positionnement à 500 ms et nouveau CUE. Stop verrouille à nouveau le GO.');
    await studio.loadURL(url + '/rundown.html');
    await waitFor(() => value('add','disabled').then(v=>!v), 'Conducteur mixte indisponible.');
    await click('add');
    await waitFor(() => value('arm','disabled').then(v=>!v), 'Ajout du graphique impossible.');
    await click('arm');
    await waitFor(() => value('go','disabled').then(v=>!v), 'Armement graphique impossible.');
    await click('go');
    await waitFor(() => server.state.live.length > 0, 'GO mixte graphique absent.');
    await waitFor(() => value('go','disabled'), 'Le GO graphique a conservé son armement.');
    await run("const k=document.getElementById('kind'); k.value='video'; k.dispatchEvent(new Event('change'))");
    await click('add');
    await waitFor(() => server.rundown.snapshot().entries.length === 2, 'Ajout du clip impossible.');
    await waitFor(() => value('edit-label','value').then(v=>v.includes('noir-rouge')), 'Sélection du clip absente.');
    await click('arm');
    await waitFor(() => value('go','disabled').then(v=>!v), 'Armement du clip au premier frame.');
    await click('go');
    await waitFor(() => server.playout.snapshot().state === 'Playing', 'Départ du clip depuis le conducteur absent.');
    assert.ok(server.state.live.length > 0);
    checkpoints.push('Conducteur mixte : un GO graphique puis un GO vidéo ; la couche graphique reste active.');
    await run("document.getElementById('kind').value='action';document.getElementById('kind').dispatchEvent(new Event('change'))");
    await click('add');
    await waitFor(()=>value('edit-label','value').then(v=>v.includes('repère')),'Sélection du repère absente.');
    await run("document.getElementById('edit-time').value=45;document.getElementById('edit-group').value='Direct';document.getElementById('edit-form').requestSubmit()");
    await waitFor(()=>server.rundown.snapshot().entries.at(-1)?.plannedMs===45000,'Durée non enregistrée.');
    await waitFor(()=>value('arm','disabled').then(v=>!v),'Repère indisponible.');
    await click('arm');await waitFor(()=>value('go','disabled').then(v=>!v),'Armement du repère absent.');
    await click('go');await waitFor(()=>value('marker','hidden').then(v=>!v),'Repère absent à l’écran.');
    assert.match(await value('timing','textContent'),/00:00:45/);
    await click('hold');await waitFor(()=>value('hold','textContent').then(v=>v.includes('Reprendre')),'HOLD non confirmé.');
    assert.equal(await value('go','disabled'),true);
    await click('stop');await waitFor(()=>server.rundown.snapshot().previous===null,'Stop de conduite non confirmé.');
    assert.ok(server.state.live.length);checkpoints.push('Le conducteur conserve groupe et durée, affiche le repère au GO et arrête sa conduite sans retirer le graphique.');
    const {stageFiles,host,freePort}=require('../scripts/verify-windows-host.cjs');
    const payload=path.join(profile,'payload-windows');
    await stageFiles(payload);
    await host(payload,path.join(profile,'tournoi-windows'),await freePort(),async winURL=>{
      await studio.loadURL(winURL);
      await waitFor(()=>run("document.querySelector('#project-title').textContent.includes('Tournoi de baby-foot')"),'Accueil du tournoi Windows absent.');
      await follow(winURL,'/playout.html');
      await waitFor(()=>value('backend','textContent').then(text=>text.includes('macOS')),'Absence de décodeur non signalée.');
      assert.equal(await value('take','disabled'),true);
      await follow(winURL,'/rundown.html');
      await waitFor(()=>value('project-name','textContent').then(text=>text.includes('Tournoi de baby-foot')),'Projet Windows absent du conducteur mixte.');
      await follow(winURL,'/production.html');
      assert.equal(await run("document.querySelector('h1').textContent"),'Régie');
    });
    checkpoints.push('Hôte du payload Windows servi à Chromium macOS : accueil tournoi, navigation opérateur et GO vidéo verrouillé sans décodeur.');
    return { result:'PASS', application:'Electron ' + process.versions.electron, checks:checkpoints };
  } finally { studio?.destroy(); deck?.close(); await server.close(); }
}

app.whenReady().then(checkStudio).then(report => { console.log(JSON.stringify(report,null,2)); if(process.env.GRAPHX_STUDIO_REPORT)fs.writeFileSync(process.env.GRAPHX_STUDIO_REPORT,JSON.stringify(report,null,2)+'\n'); app.exit(0); })
  .catch(error => { console.error(error); app.exit(1); }).finally(() => clearTimeout(deadline));
