'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {cue,validateProject,expandCue}=require('./model.cjs');
const {manifest,importArchive,exportArchive}=require('./archive.cjs');

const BUILTIN='sport-tableau-match';
const ID=/^[\w-]{1,80}$/;
const TEXT_FIELDS={title:'Texte principal',subtitle:'Texte secondaire',playersHome:'Joueurs domicile',playersAway:'Joueurs visiteurs'};
const NUMBER_FIELDS={scoreHome:['Score domicile',0,999],scoreAway:['Score visiteurs',0,999],
  timerSeconds:['Durée du décompte (s)',1,86400],stopwatchSeconds:['Départ du chronomètre (s)',0,86400]};

function fieldNames(type) {
  switch(type) {
    case 'score': return ['title','subtitle','playersHome','playersAway','scoreHome','scoreAway'];
    case 'timer': return ['title','timerSeconds'];
    case 'stopwatch': return ['title','stopwatchSeconds'];
    case 'ticker': return ['title'];
    case 'image': case 'video': return [];
    default: return ['title','subtitle'];
  }
}
function fieldsOf(template) {
  const members=expandCue(template.project,template.project.cues[0]);
  return members.flatMap(c=>fieldNames(c.type).map(key=>{
    const numeric=NUMBER_FIELDS[key];
    return {cueId:c.id,key,label:c.label+' · '+(numeric?.[0]||TEXT_FIELDS[key]),value:c[key],
      ...(numeric?{kind:'integer',min:numeric[1],max:numeric[2]}:{kind:'text',maxLength:key==='title'?2000:key.startsWith('players')?120:300})};
  }));
}

function cleanLabel(value,limit,required) {
  if(typeof value!=='string'||value.trim().length>limit||(required&&!value.trim()))throw Error('Nom ou catégorie du modèle invalide.');
  return value.trim();
}

function checkPack(project,meta) {
  if(meta?.version!==1||!project.cues[0]||meta.rootId!==project.cues[0].id)throw Error('Fichier de modèle graphique incompatible.');
  const members=expandCue(project,project.cues[0]);
  if(members.some(c=>['note','liveInput'].includes(c.type)))throw Error('Une source vidéo en direct ne peut pas être transférée dans un modèle.');
  const count=members.length+(project.cues[0].type==='scene'?1:0);
  if(count!==project.cues.length||project.cues.length>9)throw Error('Le pack doit contenir un graphique ou une scène et ses dépendances.');
  for(const c of members)if(['image','video'].includes(c.type)&&!c.media)throw Error('Ressource manquante : '+c.label);
  return {version:1,category:cleanLabel(meta.category,60,false),rootId:meta.rootId};
}

function builtIn() {
  const members=[
    cue('logo',{id:'logo',label:'Signature',title:'SPORT',position:'top-right'}),
    cue('score',{id:'score',label:'Tableau de score',title:'DOMICILE',subtitle:'VISITEURS',position:'top-left'}),
    cue('stopwatch',{id:'chrono',label:'Chronomètre',title:'Temps de jeu',position:'top-left',y:155}),
    cue('lowerthird',{id:'titre',label:'Présentation',title:'Nom de l’intervenant',subtitle:'Commentaire'})
  ];
  const root=cue('scene',{id:'match',label:'Tableau de match',sceneCueIds:members.map(c=>c.id)});
  const project=validateProject({schema:2,id:BUILTIN,name:'Tableau de match',cues:[root,...members],
    themes:[{id:'sport-nuit',name:'Sport · bleu nuit',accent:'#78aaff',background:'#101e38',textColor:'#ffffff'}]});
  return {project,meta:{version:1,category:'Sport',rootId:'match'}};
}

function describe(t) {
  return {id:t.project.id,name:t.project.name,category:t.meta.category,type:t.project.cues[0].type,
    members:expandCue(t.project,t.project.cues[0]).length,fields:fieldsOf(t),themes:t.project.themes,
    readOnly:t.project.id===BUILTIN};
}

function buildInstance(template,{fields=[],themeId=null}) {
  if(!Array.isArray(fields)||fields.length>100)throw Error('Champs d’instance invalides.');
  const descriptors=new Map(fieldsOf(template).map(f=>[f.cueId+'.'+f.key,f]));
  const project=structuredClone(template.project),used=new Set();
  for(const patch of fields) {
    const k=patch?.cueId+'.'+patch?.key,d=descriptors.get(k);
    if(!d||used.has(k))throw Error('Champ inconnu ou répété dans le modèle.');
    used.add(k);
    if(d.kind==='text'?(typeof patch.value!=='string'||patch.value.length>d.maxLength):
      (!Number.isSafeInteger(patch.value)||patch.value<d.min||patch.value>d.max))throw Error('Valeur invalide pour '+d.label);
    project.cues.find(c=>c.id===d.cueId)[d.key]=patch.value;
  }
  if(themeId!==null){
    const theme=project.themes.find(t=>t.id===themeId);if(!theme)throw Error('Thème du modèle introuvable.');
    for(const c of project.cues)for(const key of ['accent','background','textColor'])c[key]=theme[key];
  }
  return project;
}

function createGraphicTemplates(dataDir) {
  const dir=path.join(dataDir,'graphic-templates');
  let writes=Promise.resolve();
  function write(template) {
    const next=writes.then(async()=>{
      await fs.mkdir(dir,{recursive:true});
      const names=await fs.readdir(dir);if(names.filter(n=>n.endsWith('.json')).length>=200)throw Error('Bibliothèque limitée à 200 modèles personnels.');
      const id=randomUUID();template.project.id=id;
      const file=path.join(dir,id+'.json'),tmp=file+'.tmp';
      await fs.writeFile(tmp,JSON.stringify(template),{mode:0o600});await fs.rename(tmp,file);
      return describe(template);
    });
    writes=next.catch(()=>{});return next;
  }
  async function get(id) {
    if(id===BUILTIN)return builtIn();
    if(!ID.test(id)||typeof id!=='string')throw Error('Modèle invalide.');
    const data=JSON.parse(await fs.readFile(path.join(dir,id+'.json'),'utf8'));
    const project=validateProject(data.project);
    if(id!==project.id)throw Error('Identifiant du modèle invalide.');
    return {project,meta:checkPack(project,data.meta)};
  }
  return {
    async list() {
      const names=await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
      const ids=[BUILTIN,...names.filter(n=>n.endsWith('.json')).sort().map(n=>n.slice(0,-5))];
      return Promise.all(ids.map(async id=>describe(await get(id))));
    },
    async capture(source,{projectId,cueId,name,category=''}) {
      if(source.id!==projectId)throw Error('Le projet a changé.');
      const root=source.cues.find(c=>c.id===cueId);if(!root)throw Error('Graphique sélectionné introuvable.');
      const members=expandCue(source,root);
      const project=validateProject({schema:2,id:randomUUID(),name:cleanLabel(name,100,true),
        cues:root.type==='scene'?[root,...members]:[root],themes:source.themes});
      const meta=checkPack(project,{version:1,rootId:root.id,category});
      await manifest(project,dataDir,meta);
      return write({project,meta});
    },
    async instance(id,params) {
      const template=await get(id);
      await manifest(template.project,dataDir,template.meta);
      return buildInstance(template,params);
    },
    async export(id,res) {
      const {project,meta}=await get(id);await exportArchive(res,project,dataDir,meta);
    },
    async import(stream) {
      let meta;
      const project=await importArchive(stream,dataDir,(project,value)=>{meta=checkPack(project,value);});
      return write({project,meta});
    },
    async close(){await writes;}
  };
}

module.exports={ createGraphicTemplates, checkPack };
