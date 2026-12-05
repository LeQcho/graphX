export function createStingerEditor(send) {
  const field = id => document.getElementById(id);
  const scope=field('ruleScope'), target=field('ruleTarget'), direction=field('ruleDirection');
  const source=field('ruleSource'), start=field('ruleStart'), cut=field('ruleCut'), end=field('ruleEnd');
  const sound=field('ruleSound'), soundGain=field('ruleSoundGain');
  const result=field('ruleResult'), submit=field('ruleSave');
  let regie, deck, lastKey, previous, saving=false;
  function choices(select, values) {
    const key=JSON.stringify(values);
    if (select.dataset.options===key) return;
    const value=select.value;
    select.replaceChildren(...values.map(([id,text])=>new Option(text,id)));
    if (values.some(([id])=>id===value)) select.value=value;
    select.dataset.options=key;
  }
  function toggle() {
    const custom=source.value!=='inherit' && source.value!=='off';
    for (const input of [start,cut,end,sound]) input.disabled=!custom;
    soundGain.disabled=!custom||!sound.checked;
  }
  function paint() {
    if (!deck || !regie) return;
    const playlists=deck.playlists.map(p=>[p.id,p.name]);
    const clips=deck.assets.map(a=>[a.id,a.name]);
    target.disabled=scope.value==='project';
    choices(target,scope.value==='project'?[['','Bibliothèque vidéo']]:scope.value==='playlist'?playlists:clips);
    choices(source,[...(scope.value==='project'?[]:[['inherit','Hériter']]),['off','Coupe franche'],...clips]);
    const all=regie.stingerRules;
    const specific=scope.value==='project'?all?.project:scope.value==='playlist'?all?.playlists?.[target.value]:all?.clips?.[target.value];
    const rule=specific?.[direction.value] ?? null;
    const key=JSON.stringify([regie.sessionId,scope.value,target.value,direction.value,rule]);
    if (key!==lastKey) {
      lastKey=key; previous=rule;
      source.value=rule?(rule.assetId || 'off'):(scope.value==='project'?'off':'inherit');
      sound.checked=!!rule?.sound; soundGain.value=Math.round(20*Math.log10(Math.max(.001,rule?.soundGain??1))*2)/2;
      start.value=rule?.startMs ?? 0; cut.value=rule?.cutMs ?? 0; end.value=rule?.endMs ?? '';
      result.textContent='';
    }
    submit.disabled=saving || (!target.disabled && !target.value);
    toggle();
  }
  for (const select of [scope,target,direction]) select.addEventListener('change',paint);
  source.addEventListener('change',toggle); sound.addEventListener('change',toggle);
  field('stingerRule').addEventListener('submit',async e=>{
    e.preventDefault();
    if (saving || !regie) return;
    const selection=source.value==='inherit'?null:source.value==='off'?{assetId:''}:
      {assetId:source.value,startMs:Number(start.value),cutMs:Number(cut.value),endMs:end.value===''?null:Number(end.value),sound:sound.checked,soundGain:Math.pow(10,Number(soundGain.value)/20)};
    saving=true; submit.disabled=true;
    try {
      regie=await send({type:'stinger.rule',sessionId:regie.sessionId,requestId:crypto.randomUUID(),
        scope:scope.value,target:target.value,direction:direction.value,selection,previous});
      paint();
      if (scope.value==='project') window.dispatchEvent(new CustomEvent('graphx-stinger-settings',{detail:regie.profile}));
      result.textContent='Transition enregistrée.';
    } catch (error) {result.textContent=error.message;}
    finally {saving=false;submit.disabled=false;}
  });
  return (r,d)=>{regie=r;deck=d;paint();};
}
