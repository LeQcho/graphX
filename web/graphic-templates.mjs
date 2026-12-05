export function setupGraphicTemplates({modal,closeModal,current,flushDrafts,command,toast}) {
  const button=document.querySelector('#nav-templates');
  async function json(path,options){
    const res=await fetch(path,options),data=await res.json();
    if(!res.ok)throw Error(data.error||'Bibliothèque de modèles indisponible.');
    return data;
  }
  function options(select,items) { select.replaceChildren(...items.map(([text,value])=>new Option(text,value))); }
  button.addEventListener('click',async()=>{
    modal('Modèles graphiques','',`<section id="template-bank">
      <div class="field-grid"><label class="field"><span>Rechercher</span><input id="template-search" type="search"></label>
      <label class="field"><span>Catégorie</span><select id="template-category"></select></label></div>
      <label class="field"><span>Modèle</span><select id="template-choice"></select></label>
      <form id="template-instance"><div id="template-fields" class="field-grid"></div>
        <label class="field"><span>Thème de la copie</span><select id="template-theme"></select></label>
        <div class="button-row"><button class="button update" type="submit">Ajouter au conducteur</button>
        <a class="button" id="template-export" download>Exporter le modèle</a></div>
      </form><details><summary>Enregistrer la sélection comme modèle</summary><form id="template-save">
        <div class="field-grid"><label class="field"><span>Nom du modèle</span><input name="name" required maxlength="100"></label>
        <label class="field"><span>Catégorie</span><input name="category" maxlength="60" placeholder="Sport, conférence…"></label></div>
        <button class="button">Enregistrer le modèle</button></form></details>
      <label class="field"><span>Importer un modèle portable</span><input id="template-import" type="file" accept=".gxtemplate,application/octet-stream"></label>
    </section>`);
    const scope=document.querySelector('#template-bank');
    const el=s=>scope.querySelector(s),choice=el('#template-choice'),filter=el('#template-category'),search=el('#template-search');
    const form=el('#template-instance'),themes=el('#template-theme'),save=el('#template-save');
    const source=current();
    save.elements.name.value=source.cue?.label||'';
    const projectId=source.projectId;
    let items=[],batch=false;
    const selected=()=>items.find(t=>t.id===choice.value);
    const handle=fn=>async event=>{
      event.preventDefault();
      if(batch)return;
      batch=true;const sender=event.submitter||event.currentTarget;if('disabled' in sender)sender.disabled=true;
      try{await fn(event);}catch(error){toast(error.message,true);}
      finally{batch=false;if('disabled' in sender)sender.disabled=false;}
    };
    function fields(){
      const t=selected();
      form.hidden=!t;
      if(!t)return;
      const controls=t.fields.map((field,index)=>{
        const label=document.createElement('label'),name=document.createElement('span'),input=document.createElement('input');
        label.className='field';name.textContent=field.label;input.name=String(index);
        if(field.kind==='integer'){input.type='number';input.min=String(field.min);input.max=String(field.max);input.step='1';input.required=true;}
        else input.maxLength=field.maxLength;
        input.value=String(field.value);label.append(name,input);return label;
      });
      el('#template-fields').replaceChildren(...controls);
      options(themes,[['Couleurs du modèle',''],...t.themes.map(v=>[v.name,v.id])]);
      el('#template-export').href='/api/v2/templates/'+encodeURIComponent(t.id)+'/archive';
    }
    function list(preferred){
      const query=search.value.trim().toLocaleLowerCase();
      const matches=items.filter(t=>(!filter.value||t.category===filter.value)&&
        (!query || (t.name+' '+t.category).toLocaleLowerCase().includes(query)));
      const previous=preferred || choice.value;
      options(choice,matches.length?matches.map(t=>[t.name+(t.category?' · '+t.category:''),t.id]):[['Aucun modèle correspondant','']]);
      if(matches.some(t=>t.id===previous))choice.value=previous;
      fields();
    }
    async function reload(preferred){
      items=await json('/api/v2/templates');
      if(!scope.isConnected)return;
      const category=filter.value;
      options(filter,[['Toutes les catégories',''],...[...new Set(items.map(t=>t.category).filter(Boolean))].sort().map(v=>[v,v])]);
      if(!preferred && [...filter.options].some(o=>o.value===category))filter.value=category;
      if(preferred)search.value='';
      list(preferred);
    }
    filter.onchange=()=>list();search.oninput=()=>list();choice.onchange=fields;
    form.onsubmit=handle(async()=>{
      const t=selected();if(!t)return;
      const fields=t.fields.map((f,i)=>({cueId:f.cueId,key:f.key,value:f.kind==='integer'?form.elements.namedItem(String(i)).valueAsNumber:form.elements.namedItem(String(i)).value}));
      await command({type:'templateUse',projectId,templateId:t.id,fields,themeId:themes.value||null});
      closeModal();toast('Copie du modèle ajoutée au conducteur.');
    });
    save.onsubmit=handle(async()=>{
      await flushDrafts();
      const t=await json('/api/v2/templates',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({projectId,cueId:source.cue?.id,name:save.elements.name.value,category:save.elements.category.value})});
      await reload(t.id);toast('Modèle enregistré.');
    });
    el('#template-import').onchange=handle(async event=>{
      const file=event.target.files?.[0];if(!file)return;
      const t=await json('/api/v2/templates/import',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
      await reload(t.id);toast('Modèle et ressources importés.');
    });
    try {await reload();}catch(e){if(scope.isConnected)toast(e.message,true);}
  });
}
