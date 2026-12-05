'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { isIPv4 } = require('node:net');

const integer = value => Number.isSafeInteger(value) && value >= 1 && value <= 2147483647;
const nonempty = value => typeof value === 'string' && value.trim() && value.length <= 200;

function benchProfile(input) {
  if (!input || !isIPv4(input.address) || !nonempty(input.uniqueId) || !nonempty(input.model) ||
      !integer(input.me) || input.me > 4) throw Error('Identité du banc et M/E requis.');
  function key(spec) {
    if (!spec || !integer(spec.number) || spec.number > 16 || !integer(spec.fill) || !integer(spec.key)) {
      throw Error('Patch Fill/Key du DSK requis.');
    }
    return { number:spec.number, fill:spec.fill, key:spec.key };
  }
  const graphxDSK=key(input.graphxDSK), replayDSK=key(input.replayDSK);
  const { preMultiplied, clip, gain, inverse }=input.graphxDSK;
  if (graphxDSK.number===replayDSK.number || typeof preMultiplied!=='boolean' || typeof inverse!=='boolean' ||
      !Number.isFinite(clip) || !Number.isFinite(gain)) throw Error('Étalonnage du DSK GraphX ou séparation Replay invalide.');
  return {address:input.address,uniqueId:input.uniqueId,model:input.model,me:input.me,
    graphxDSK:{...graphxDSK,preMultiplied,clip,gain,inverse},replayDSK};
}

function runHelper(binary, spec, signal) {
  return new Promise((resolve,reject)=>{
    const child=execFile(binary,['--bench-cut'],{signal,timeout:8000,killSignal:'SIGKILL',maxBuffer:16384},(err,out)=>{
      if(err) return reject(err);
      try {resolve(JSON.parse(out));} catch(e){reject(e);}
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(spec));
  });
}

async function syncDirectory(dir) {
  const fd=await fs.open(dir,'r');
  try { await fd.sync(); } finally { await fd.close(); }
}

async function writeOnce(file, value) {
  const fd=await fs.open(file,'wx',0o600);
  try { await fd.writeFile(JSON.stringify(value)); await fd.sync(); } finally { await fd.close(); }
  await syncDirectory(path.dirname(file));
}

function createAtemCut({binary,dataDir,profile,run=runHelper}) {
  const patch=benchProfile(profile);
  const dir=path.join(dataDir,'atem-rehearsal');
  const lock=path.join(dir,'pending.json');
  const pending=new Map();

  async function perform(spec,fingerprint,signal) {
    await fs.mkdir(dir,{recursive:true, mode:0o700});
    await syncDirectory(dataDir);
    const file=path.join(dir,spec.transactionId+'.json');
    async function previous() {
      let record;
      try {record=JSON.parse(await fs.readFile(file,'utf8'));}
      catch(e) {if(e.code==='ENOENT') return null;throw Error('Journal de CUT illisible. Vérifier le banc.');}
      if(record.fingerprint!==fingerprint) throw Error('Transaction déjà affectée à une autre intention.');
      return record.result;
    }
    const saved=await previous(); if(saved) return saved;
    if(spec.expiresAtMs<=Date.now() || spec.expiresAtMs>Date.now()+5000) throw Error('Fenêtre de répétition expirée ou hors limite.');
    try {await writeOnce(lock,{transactionId:spec.transactionId,fingerprint});}
    catch(e){if(e.code==='EEXIST') throw Error('CUT en cours ou résultat incertain. Relever le Programme avant réarmement.');throw e;}
    let release=false;
    try {
      const completed=await previous();
      if(completed){release=true;return completed;}
      const reservation={fingerprint,result:{state:'unknown',reason:'Transaction réservée. Aucun renvoi automatique.'}};
      await writeOnce(file,reservation);
      let result;
      try {
        if(signal?.aborted || Date.now()>=spec.expiresAtMs)result={state:'rejected',reason:'Autorisation de CUT révoquée avant envoi.'};
        else result=await run(binary,{...spec,dispatchDirectory:path.resolve(dir),fingerprint},signal);
      }
      catch { result={state:'unknown',reason:'Le processus SDK ne confirme pas son résultat.'}; }
      if(!['rejected','confirmed','unknown'].includes(result?.state) ||
         (result.state==='confirmed' && (result.program!==spec.expectedPreview || result.preview!==spec.expectedProgram))) {
        result={state:'unknown',reason:'Confirmation SDK absente ou incohérente.'};
      }
      const tmp=file+'.complete';
      await writeOnce(tmp,{fingerprint,result});
      await fs.rename(tmp,file);await syncDirectory(dir);
      release=result.state!=='unknown';
      return result;
    } finally {
      if(release){await fs.unlink(lock);await syncDirectory(dir);}
    }
  }

  return { execute(input,signal) {
    const { transactionId, expectedProgram, expectedPreview, expiresAtMs }=input||{};
    if(typeof transactionId!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(transactionId) || transactionId==='pending' ||
        !integer(expectedProgram) || !integer(expectedPreview) || expectedProgram===expectedPreview || !Number.isSafeInteger(expiresAtMs)) {
      throw Error('Identifiant, Programme, Preview et échéance de la répétition requis.');
    }
    const spec={transactionId,expectedProgram,expectedPreview,expiresAtMs,profile:patch};
    const fingerprint=createHash('sha256').update(JSON.stringify(spec)).digest('hex');
    const old=pending.get(transactionId);
    if(old){if(old.fingerprint!==fingerprint)throw Error('Transaction déjà affectée à une autre intention.');return old.promise;}
    const promise=perform(spec,fingerprint,signal).finally(()=>pending.delete(transactionId));
    pending.set(transactionId,{fingerprint,promise});
    return promise;
  }};
}

module.exports={ createAtemCut, benchProfile };
