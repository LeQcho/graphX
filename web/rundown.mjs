const $ = id => document.getElementById(id);
const kinds={graphic:'Graphique',video:'Vidéo directe','transition.in':'Entrée clip','transition.out':'Retour Preview',audio:'Audio',action:'Action locale',group:'Groupe',note:'Note'};
const info=kind=>kind==='group'||kind==='note';
function duration(ms){
  const seconds=Math.floor(Math.max(0,ms)/1000);
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,'0')).join(':');
}
function timing(){
  const t=state?.timing;if(!t)return;
  const delta=online && t.running?performance.now()-lastPulseTiming:0,elapsed=t.elapsedMs+delta;
  $('timing').textContent='Prévu '+duration(t.plannedMs)+' · Écoulé '+duration(elapsed)+' · Restant '+duration(t.plannedMs-elapsed);
  $('top-timing').hidden=!t.current;
  if(t.current)$('top-timing').textContent='Top en cours · Écoulé '+duration(t.current.elapsedMs+delta)+' · Restant '+duration(t.current.remainingMs-delta);
}
let state, deck, project, selected, online = false, pending = false;
let rowKey, editorKey, targetKey, lastPulse = 0,lastPulseTiming=0;
function notify(text, error = false) {
  $('notice').textContent = text; $('notice').hidden = !text; $('notice').dataset.error = String(error);
}
function row(entry, index) {
  const li = document.createElement('li'), b = document.createElement('button');
  b.className = 'row'; b.type = 'button'; b.dataset.rowId = entry.id;
  b.setAttribute('aria-pressed',String(selected === entry.id));
  const order = document.createElement('small'); order.textContent = String(index+1).padStart(2,'0');
  const label = document.createElement('strong'); label.textContent = entry.label;
  const status = document.createElement('span');
  const progress=entry.id===state.previous?.rowId?'En cours':Object.hasOwn(state.completed||{},entry.id)?'Passé '+duration(state.completed[entry.id]):'';
  status.textContent = [kinds[entry.kind],entry.group,entry.plannedMs?duration(entry.plannedMs):'',entry.skip ? 'Ignoré' : '',entry.id === state.armedId ? 'Armé' : progress].filter(Boolean).join(' · ');
  b.append(order,label,status); b.onclick = () => { selected = entry.id; draw(); }; li.append(b); return li;
}
function draw() {
  const rows = state?.entries || [];
  const e = rows.find(e => e.id === selected);
  const ready = online && !pending && !state?.busy;
  const arm = rows.find(e => e.id === state?.armedId);
  $('project-name').textContent = project?.name || '';
  $('connection').textContent = online ? 'Moteur connecté' : 'Moteur déconnecté';
  $('armed').textContent = arm?.label || 'Aucun top';
  $('last').textContent = 'Dernier GO : ' + (state?.previous?.label || '—');
  timing();$('marker').hidden=!state?.marker;if(state?.marker)$('marker').textContent='Repère · '+state.marker.label+' · '+new Date(state.marker.time).toLocaleTimeString('fr-FR');
  $('gate').textContent = !online ? 'GO verrouillé • état inconnu' : state.ready ? 'Prêt pour GO' : state.reason;
  $('go').disabled = !(ready && state?.ready); $('disarm').disabled = !(online && (arm || state?.busy || state?.previous));
  $('hold').disabled=!online;$('hold').textContent=state?.held?'Reprendre la conduite':'HOLD conduite';$('stop').disabled=!online;
  $('arm').disabled = !(ready && !state?.held && e && !e.skip && !info(e.kind));
  const i = rows.indexOf(e);
  $('up').disabled = !(ready && i > 0); $('down').disabled = !(ready && i >= 0 && i < rows.length - 1 &&
    (e.kind!=='group' || rows.slice(i+1).some(r=>r.kind==='group')));
  $('skip').disabled = !(ready && e && !info(e.kind)); $('skip').textContent = e?.skip ? 'Réintégrer' : 'Ignorer';
  $('remove').disabled = !(ready && e); $('add-controls').disabled = !ready; $('edit-controls').disabled = !(ready && e);
  const cursor = rows.findIndex(e => e.id === state?.cursor);
  const playable = e => !state?.held && !e.skip && !info(e.kind);
  $('previous').disabled = !ready || !rows.slice(0,Math.max(0,cursor)).some(playable);
  $('next').disabled = !ready || !rows.slice(cursor+1).some(playable);
  const sig = JSON.stringify([rows,selected,state?.armedId,state?.previous?.rowId,state?.completed]);
  if (sig !== rowKey) {
    rowKey = sig; const focus = document.activeElement?.dataset.rowId;
    $('rows').replaceChildren(...rows.map(row));
    if (focus) [...$('rows').querySelectorAll('button')].find(el => el.dataset.rowId === focus)?.focus();
    if (!rows.length) { const empty=document.createElement('li'); empty.className='empty'; empty.textContent='Conducteur vide.'; $('rows').append(empty); }
  }
  const editing = JSON.stringify([e?.id,e?.label,e?.notes,e?.group,e?.plannedMs]);
  if (editing !== editorKey) { editorKey = editing; $('edit-label').value=e?.label || ''; $('edit-notes').value=e?.notes || '';
    $('edit-group').value=e?.group||'';$('edit-time').value=e?.plannedMs===undefined?'':String(e.plannedMs/1000); }
  const kind = $('kind').value;
  const targets = kind === 'graphic' ? (project?.cues || []).filter(c => c.type !== 'note').map(c=>[c.id,c.label])
    : ['video','transition.in'].includes(kind) ? (deck?.assets || []).map(a=>[a.id,a.name])
    : kind==='audio'?[['mute','Couper le son programme'],['unmute','Ouvrir le son programme sur sa destination sélectionnée']]
    : kind==='action'?[['marker','Poser un repère de conduite']]:[];
  const sigTargets = JSON.stringify([kind,targets]);
  if (sigTargets !== targetKey) {
    targetKey = sigTargets; const old = $('target').value;
    $('target').replaceChildren(...targets.map(([id,text])=>new Option(text,id)));
    if (targets.some(([id])=>id === old)) $('target').value=old;
  }
  $('note-label').hidden = !info(kind); $('target-label').hidden = info(kind)||kind==='transition.out';
  $('note-label-input').required = info(kind);
  $('add').disabled = !ready || (!info(kind) && kind!=='transition.out' && !targets.length);
}
async function command(type, fields = {}) {
  if (!state || !online || (pending && !['disarm','hold','stop'].includes(type))) return;
  const sessionId = state.sessionId, epoch = state.epoch;
  notify(''); pending=true; draw();
  try {
    const response = await fetch('/api/v2/rundown/commands',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ type,sessionId,epoch,requestId:crypto.randomUUID(),...fields })});
    const result = await response.json(); if (!response.ok) throw Error(result.message || result.error || 'HTTP '+response.status);
    if (online && state.sessionId === sessionId && result.rundown.epoch >= state.epoch){state=result.rundown;lastPulseTiming=performance.now();}
    if (type === 'add' && result.rundown.entries.length) selected = result.rundown.entries.at(-1).id;
  } catch(e) { notify(e.message,true); } finally { pending=false; draw(); }
}
$('kind').onchange = draw;
$('add-form').onsubmit = e => { e.preventDefault(); const kind=$('kind').value;
  command('add',{kind,targetId:$('target').value,projectId:project.id,...(info(kind)?{label:$('note-label-input').value}:{})}); };
$('edit-form').onsubmit = e => { e.preventDefault(); command('edit',{id:selected,label:$('edit-label').value,notes:$('edit-notes').value,
  group:$('edit-group').value.trim(),plannedMs:Math.round(($('edit-time').valueAsNumber||0)*1000)}); };
$('arm').onclick = () => command('arm',{id:selected});
$('go').onclick = () => command('go',{id:state.armedId});
for (const name of ['previous','next','disarm']) $(name).onclick = () => command(name);
$('hold').onclick=()=>command(state.held?'resume':'hold');$('stop').onclick=()=>command('stop');
for (const [id,delta] of [['up',-1],['down',1]]) $(id).onclick = () => command('move',{id:selected,delta});
$('skip').onclick = () => command('edit',{id:selected,skip:!state.entries.find(e => e.id===selected).skip});
$('remove').onclick = () => command('remove',{id:selected});
document.addEventListener('keydown', e => { if (e.repeat && e.target.closest?.('button') && ['Enter',' '].includes(e.key)) e.preventDefault(); });
const stream = new EventSource('/api/events?heartbeat=1');
stream.onmessage = event => {
  lastPulse = performance.now(); const s = JSON.parse(event.data);
  if (!s.rundown) { online=false; draw(); return; }
  state=s.rundown;lastPulseTiming=performance.now();deck=s.playout;project=s.project;online=true;
  if (!state.entries.some(e => e.id === selected)) selected=state.entries[0]?.id || null;
  draw();
};
stream.addEventListener('heartbeat',()=>{lastPulse=performance.now();});
stream.onerror=()=>{online=false;draw();};
setInterval(()=>{if(online && performance.now()-lastPulse>4000){online=false;draw();}else timing();},500);
draw();
