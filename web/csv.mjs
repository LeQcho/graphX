const aliases={nom:'title',name:'title',title:'title',titre:'title',fonction:'subtitle',function:'subtitle',subtitle:'subtitle','sous-titre':'subtitle',label:'label',libelle:'label',group:'group',groupe:'group',notes:'notes',note:'notes',type:'type',skip:'skip',ignorer:'skip'};
const numeric={scorehome:['scoreHome',0,999],scoreaway:['scoreAway',0,999],timerseconds:['timerSeconds',1,86400],
 stopwatchseconds:['stopwatchSeconds',0,86400],layer:['layer',1,8]};
function column(input){
 const k=input.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 return numeric[k]?.[0] || (Object.hasOwn(aliases,k)?aliases[k]:null);
}
function rowCue(pairs,line){
 const cue={type:'lowerthird'},used=new Set();
 for(const [key,value] of pairs){
  if(!key)continue;
  if(used.has(key))throw Error(`Ligne ${line} : champ répété.`);
  used.add(key);
  const number=numeric[key.toLowerCase()];
  if(number){
   const n=typeof value==='number'?value:typeof value==='string'&&value.trim()!==''?Number(value):NaN;
   if(!Number.isInteger(n)||n<number[1]||n>number[2])throw Error(`Ligne ${line} : valeur incorrecte pour ${key}.`);
   cue[key]=n;
  }else if(key==='skip'){cue.skip=['1','true','oui','yes'].includes(String(value).toLowerCase());}
  else{
   if(typeof value!=='string')throw Error(`Ligne ${line} : texte attendu pour ${key}.`);
   cue[key]=value.trim();
  }
 }
 if(!cue.title)throw Error(`Ligne ${line} : nom vide.`);
 if(!['lowerthird','title','ticker','logo','timer','stopwatch','score','fullscreen','note'].includes(cue.type))throw Error(`Ligne ${line} : type inconnu.`);
 cue.label=cue.label||cue.title;cue.skip=cue.skip===true;return cue;
}
export function parseGraphicData(source){
 const data=source.trimStart();
 if(!data.startsWith('[')&&!data.startsWith('{'))return parseCSV(source);
 if(source.length>1024*1024)throw Error('Fichier limité à 1 Mo.');
 let entries;try{entries=JSON.parse(data);}catch{throw Error('JSON invalide.');}
 if(!Array.isArray(entries)||!entries.length||entries.length>250)throw Error('Utilise un tableau JSON de 1 à 250 lignes.');
 return entries.map((row,i)=>{
  if(!row||Array.isArray(row)||typeof row!=='object')throw Error(`Ligne ${i+1} : objet JSON attendu.`);
  const pairs=Object.entries(row).map(([k,v])=>{const key=column(k);if(!key)throw Error(`Ligne ${i+1} : champ inconnu ${k}.`);return [key,v];});
  return rowCue(pairs,i+1);
 });
}
export function parseCSV(source){
 if(source.length>1024*1024)throw Error('CSV limité à 1 Mo.');source=source.replace(/^\uFEFF/,'');
 const header=source.split(/\r?\n/,1)[0],delimiter=(header.match(/;/g)||[]).length>(header.match(/,/g)||[]).length?';':',';
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<source.length;i++){const ch=source[i];if(ch==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++;}else if(quoted||!cell)quoted=!quoted;else throw Error('Guillemet inattendu dans le CSV.');}else if(ch===delimiter&&!quoted){row.push(cell);cell='';}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&source[i+1]==='\n')i++;row.push(cell);if(row.some(c=>c.trim()))rows.push(row);row=[];cell='';}else cell+=ch;}
 if(quoted)throw Error('Guillemets non fermés dans le CSV.');row.push(cell);if(row.some(c=>c.trim()))rows.push(row);
 if(rows.length<2)throw Error('Ajoute une ligne d’en-tête et au moins un intervenant.');
 const fields=rows.shift().map(column);
 if(!fields.includes('title'))throw Error('Colonne « nom », « titre » ou « title » requise.');
 const defined=fields.filter(Boolean);if(new Set(defined).size!==defined.length)throw Error('Deux colonnes désignent le même champ.');
 if(rows.length>250)throw Error('250 lignes maximum.');
 return rows.map((values,i)=>{
  if(values.length!==fields.length)throw Error(`Ligne ${i+2} : nombre de colonnes incorrect.`);
  return rowCue(fields.map((key,j)=>[key,values[j]]),i+2);
 });
}
