'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const { validateProject } = require('../app/model.cjs');
const { validate:validateLibrary, FORMATS, validContainer } = require('../app/playout-library.cjs');
const { IMAGE_NAME, VIDEO_NAME, MAX_IMAGE, MAX_VIDEO, isWebM, imageHeaderValid } = require('../app/media.cjs');
const { validateRundownFile } = require('../app/rundown.cjs');
const { checkPack } = require('../app/graphic-templates.cjs');
const { editRule } = require('../app/stinger-rules.cjs');

const magic = Buffer.from('GRAPHX-SHOW-2\n');
const maxMetadata = 16 * 1024 ** 2;
const digest = bytes => createHash('sha256').update(bytes).digest();
function ensure(value, why) { if (!value) throw Error(why); }
async function safeFile(root, relative) {
  const name = path.join(root,relative);
  ensure(await fs.realpath(name) === name,'Lien symbolique refusé dans le spectacle : '+relative);
  const handle = await fs.open(name,constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try { ensure((await handle.stat()).isFile(),'Fichier régulier attendu : '+relative); return handle; }
  catch(e) { await handle.close(); throw e; }
}
async function config(root, name, optional) {
  let h;
  try {
    h = await safeFile(root,name);
    ensure((await h.stat()).size <= maxMetadata,'Configuration trop grande : '+name);
    return JSON.parse(await h.readFile('utf8'));
  } catch(e) { if(e.code === 'ENOENT' && optional !== undefined) return optional; throw e; }
  finally { await h?.close(); }
}
async function names(root, relative) {
  const dir = path.join(root,relative);
  try {
    ensure(await fs.realpath(dir) === dir,'Lien symbolique refusé : '+relative);
    return (await fs.readdir(dir)).sort();
  } catch(e) { if(e.code === 'ENOENT') return []; throw e; }
}
function portableProject(input) {
  const project = validateProject(input);
  project.settings.deviceId = '';
  for (const c of project.cues) {
    if (c.type === 'scene') {
      ensure(c.sceneCueIds.every(id=>project.cues.some(member=>member.id === id && member.type !== 'scene')),
        'Référence de scène absente : '+c.label);
    }
  }
  return project;
}
function normalize(input) {
  ensure(input?.version===1 && Array.isArray(input.templates) && input.templates.length<=200 &&
    Array.isArray(input.graphMedia),'Manifeste de spectacle invalide.');
  const project = portableProject(input.project);
  const ids = new Set();
  const templates = input.templates.map(t=>{
    ensure(t?.project?.id && /^[\w-]{1,80}$/.test(t.project.id) && !ids.has(t.project.id) && t.project.id!=='sport-tableau-match','ID de modèle invalide.');
    ids.add(t.project.id);
    const p = portableProject(t.project);
    return {project:p,meta:checkPack(p,t.meta)};
  });
  const library=validateLibrary(input.library);
  const incoming=validateRundownFile(input.rundown);
  const entries=incoming.map(e=>{
    const {id,kind,label,notes,skip}=e;
    if(kind==='graphic') ensure(e.projectId===project.id && project.cues.some(c=>c.id===e.targetId),'Top lié à un autre projet ou graphique manquant : '+label);
    if(kind==='video'||kind==='transition.in')ensure(library.assets.some(a=>a.id===e.targetId),'Clip de conducteur absent : '+label);
    return {id,kind,targetId:['note','group','transition.out'].includes(kind)?null:e.targetId,projectId:kind==='graphic'?e.projectId:null,label,notes,skip,
      ...(e.group===undefined?{}:{group:e.group}),...(e.plannedMs===undefined?{}:{plannedMs:e.plannedMs})};
  });
  const graphNames=new Set();
  const graphMedia=input.graphMedia.map(item=>{
    const {name,bytes}=item;
    ensure((IMAGE_NAME.test(name)||VIDEO_NAME.test(name)) && Number.isSafeInteger(bytes) && bytes>0 &&
      bytes <= (VIDEO_NAME.test(name)?MAX_VIDEO:MAX_IMAGE) && !graphNames.has(name),'Média graphique invalide ou dupliqué.');
    graphNames.add(name);return {name,bytes};
  });
  for (const p of [project,...templates.map(t=>t.project)]) {
    for(const c of p.cues) ensure(!c.media || graphNames.has(c.media),'Fichier graphique absent : '+c.label);
  }
  return {version:1,project,templates,library,rundown:{version:1,entries},graphMedia};
}
async function sourceDescription(root) {
  const project=await config(root,'project.json');
  const library=await config(root,'playout/library.json',{version:1,assets:[],playlists:[{id:'default',name:'Principale',ids:[],mode:'manual'}],selectedPlaylistId:'default'});
  const rundown=await config(root,'rundown-v2.json',{version:1,entries:[]});
  const legacy=await config(root,'production-v2.json',{});
  for (const [direction,assetKey,timeKey] of [['in','entryAsset','entryCutMs'],['out','exitAsset','exitCutMs']]) {
    if (legacy[assetKey] && !library.stingerRules?.project?.[direction]) {
      editRule(library,{scope:'project',direction,selection:{assetId:legacy[assetKey],cutMs:legacy[timeKey] || 0}});
    }
  }
  const graphMedia=[];
  for(const name of await names(root,'media')) if(IMAGE_NAME.test(name)||VIDEO_NAME.test(name)){
    const h=await safeFile(root,path.join('media',name));
    try { graphMedia.push({name,bytes:(await h.stat()).size}); } finally {await h.close();}
  }
  const templates=[];
  for(const filename of await names(root,'graphic-templates')) if(filename.endsWith('.json')) {
    const t=await config(root,path.join('graphic-templates',filename));
    ensure(filename === t?.project?.id+'.json','Identité du modèle différente du nom du fichier.');
    templates.push(t);
  }
  return normalize({version:1,project,templates,rundown,library,graphMedia});
}
function blobs(show) {
  const result=[];
  for(const item of show.graphMedia){
    const ext=path.extname(item.name).slice(1);
    result.push({relative:path.join('media',item.name),size:item.bytes,sha:item.name.split('.')[0],
      check:bytes=>ext==='webm' ? isWebM(bytes) : imageHeaderValid(bytes,ext)});
  }
  for(const a of show.library.assets)result.push({relative:path.join('playout',a.id+'.'+FORMATS.get(a.mime)),size:a.bytes,sha:a.id,
    check:bytes=>validContainer(a.mime,bytes)});
  return result;
}
async function transfer(input, output, size, wanted, label, check) {
  const hash=createHash('sha256'), buffer=Buffer.allocUnsafe(Math.min(256*1024,size));
  let remaining=size, head=Buffer.alloc(0);
  while (remaining>0) {
    const {bytesRead}=await input.read(buffer,0,Math.min(buffer.length,remaining));
    ensure(bytesRead,'Spectacle tronqué : '+label);
    const bytes=buffer.subarray(0,bytesRead);
    if(head.length<4096)head=Buffer.concat([head,bytes.subarray(0,4096-head.length)]);
    hash.update(bytes); await output.writeFile(bytes); remaining-=bytesRead;
  }
  ensure(hash.digest('hex')===wanted && check(head),'Fichier de spectacle altéré ou illisible : '+label);
}
async function read(handle,n) {
  const data=Buffer.alloc(n);
  for(let offset=0;offset<n;){
    const {bytesRead}=await handle.read(data,offset,n-offset);
    ensure(bytesRead,'Manifeste de spectacle tronqué.');offset+=bytesRead;
  }
  return data;
}
async function inactive(root) {
  try {
    const lock=await fs.readlink(path.join(root,'SingletonLock'));
    const match=/^(.*)-(\d+)$/.exec(lock);
    if(match && match[1]===os.hostname()){
      try {process.kill(Number(match[2]),0);}catch(e){if(e.code==='ESRCH')return;throw e;}
      throw Error('Quitter GraphX avant l’export du profil actif.');
    }
  } catch(e){if(!['ENOENT','EINVAL'].includes(e.code))throw e;}
}
async function requireNew(dest) {
  try {await fs.lstat(dest);}
  catch(e){if(e.code==='ENOENT')return;throw e;}
  throw Error('La destination existe déjà : '+dest);
}
function summary(show) {return {projet:show.project.name,graphiques:show.project.cues.length,mediasGraphiques:show.graphMedia.length,
  clips:show.library.assets.length,playlists:show.library.playlists.length,modeles:show.templates.length,tops:show.rundown.entries.length};}

async function exportShow(source,destination) {
  const root=await fs.realpath(source), dest=path.resolve(destination);
  await requireNew(dest);await inactive(root);
  const show=await sourceDescription(root);
  const metadata=Buffer.from(JSON.stringify(show));
  ensure(metadata.length<=maxMetadata,'Bibliothèque de spectacle trop grande.');
  const len=Buffer.alloc(4);len.writeUInt32BE(metadata.length);
  const tmp=path.join(path.dirname(dest),'.gxshow-'+randomUUID()+'.tmp');
  let claimed=false;
  let file=await fs.open(tmp,'wx',0o600);
  try{
    await file.writeFile(Buffer.concat([magic,len,digest(metadata),metadata]));
    for(const item of blobs(show)){
      const handle=await safeFile(root,item.relative);
      try {
        ensure((await handle.stat()).size===item.size,'Média modifié : '+item.relative);
        await transfer(handle,file,item.size,item.sha,item.relative,item.check);
      } finally {await handle.close();}
    }
    await inactive(root);
    ensure(JSON.stringify(await sourceDescription(root))===metadata.toString(),'Le spectacle a changé pendant l’export.');
    await file.sync();await file.close();file=null;
    // Publish only a completed archive; refuse a destination created concurrently.
    const reservation=await fs.open(dest,'wx',0o600);claimed=true;await reservation.close();
    await fs.rename(tmp,dest);claimed=false;
    return summary(show);
  }finally{
    await file?.close();await fs.rm(tmp,{force:true});
    if(claimed)await fs.unlink(dest);
  }
}

async function restoreShow(source,destination) {
  const dest=path.resolve(destination);
  await requireNew(dest);
  const input=await fs.open(source,'r');
  let stage,claimed=false;
  try {
    const stat=await input.stat();ensure(stat.isFile(),'Fichier de spectacle attendu.');
    ensure((await read(input,magic.length)).equals(magic),'Ce fichier ne contient pas un spectacle GraphX 2.');
    const len=(await read(input,4)).readUInt32BE();ensure(len>0 && len<=maxMetadata,'Longueur de manifeste incorrecte.');
    const expected=await read(input,32), bytes=await read(input,len);
    ensure(digest(bytes).equals(expected),'Empreinte du manifeste incorrecte.');
    const show=normalize(JSON.parse(bytes));const files=blobs(show);
    ensure(magic.length+4+32+len+files.reduce((sum,f)=>sum+f.size,0)===stat.size,'Taille de spectacle incohérente.');
    stage=await fs.mkdtemp(path.join(path.dirname(dest),'.gxrestore-'));
    for (const dir of ['media','playout','graphic-templates'])await fs.mkdir(path.join(stage,dir),{mode:0o700});
    for(const item of files){
      const output=await fs.open(path.join(stage,item.relative),'wx',0o600);
      try {await transfer(input,output,item.size,item.sha,item.relative,item.check);}finally{await output.close();}
    }
    const write=(name,data)=>fs.writeFile(path.join(stage,name),JSON.stringify(data,null,2),{mode:0o600,flag:'wx'});
    await write('project.json',show.project);
    await write('playout/library.json',show.library);
    await write('rundown-v2.json',show.rundown);
    for(const template of show.templates)await write(path.join('graphic-templates',template.project.id+'.json'),template);
    // macOS/POSIX rename can replace an empty directory: reserve it exclusively before publishing.
    // Windows refuses to replace an existing directory, so the rename itself enforces exclusivity.
    if(process.platform!=='win32'){await fs.mkdir(dest,{mode:0o700});claimed=true;}
    await fs.rename(stage,dest);stage=null;claimed=false;
    return summary(show);
  } finally{
    await input.close();
    if(stage)await fs.rm(stage,{recursive:true,force:true});
    if(claimed)await fs.rmdir(dest);
  }
}
if(require.main===module){
  const [action,src,dest,...rest]=process.argv.slice(2);
  if(!['export','restore'].includes(action)||!src||!dest||rest.length){
    console.error('Utilisation : show-archive.cjs export PROFIL ARCHIVE.gxshow | restore ARCHIVE.gxshow NOUVEAU_PROFIL');process.exitCode=2;
  } else (action==='export'?exportShow:restoreShow)(src,dest).then(info=>console.log(JSON.stringify(info,null,2)))
    .catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={exportShow,restoreShow};
