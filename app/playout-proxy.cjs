'use strict';

const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID, createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const exec = promisify(execFile);

// The portable library contains the original. Proxies are rebuildable, content-addressed workstation files.
function createPlayoutProxy({library}) {
  const dir = path.join(library.dir,'proxies-v1');
  const pending = new Map(), verified = new Map(), controller = new AbortController();
  let queue = Promise.resolve();
  function valid(asset) { return asset?.mime === 'video/quicktime' && library.find(asset.id)?.id === asset.id; }
  async function digest(filename) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(filename, {signal:controller.signal})) hash.update(chunk);
    return hash.digest('hex');
  }
  async function stamp(target) {
    const info = await fs.stat(target,{bigint:true}).catch(() => null);
    return info?.isFile() && info.size > 0n ? [info.dev,info.ino,info.size,info.ctimeNs].join('/') : null;
  }
  async function file(asset) {
    if (!valid(asset)) return null;
    const target = path.join(dir,asset.id+'.mp4'), id = await stamp(target);
    if (!id) return null;
    if (verified.get(asset.id) === id) return target;
    const manifest = await fs.readFile(target+'.sha256','utf8').catch(()=>null);
    if (manifest && await digest(target) === manifest && await stamp(target) === id) {
      verified.set(asset.id,id);
      return target;
    }
    return null;
  }
  function prepare(asset) {
    if (!valid(asset) || process.platform !== 'darwin') return Promise.reject(Error('La préparation du dérivé MOV requiert le moteur macOS.'));
    if (pending.has(asset.id)) return pending.get(asset.id);
    const task = queue.then(async () => {
      controller.signal.throwIfAborted();
      const stamp = library.stamp(asset);
      if (await file(asset)) return;
      await library.verify(asset,stamp,controller.signal);
      await fs.mkdir(dir,{recursive:true});
      const tmp = path.join(dir,'.partial-'+randomUUID()+'.mp4'), target = path.join(dir,asset.id+'.mp4');
      try {
        const bin = process.resourcesPath && require('electron').app?.isPackaged ?
          path.join(process.resourcesPath,'bin/graphx-avframes') : path.resolve(__dirname,'../build/graphx-avframes');
        await exec(bin,['--playout-proxy',library.file(asset),tmp],{signal:controller.signal,timeout:2*60*60*1000,maxBuffer:16384});
        if (library.stamp(asset)!==stamp) throw Error('Le master a changé pendant le transcodage.');
        const info = await fs.stat(tmp);
        if (!info.isFile() || !info.size) throw Error('Dérivé de lecture vide.');
        await fs.writeFile(tmp+'.sha256',await digest(tmp),{mode:0o600});
        await fs.rename(tmp,target);
        await fs.rename(tmp+'.sha256',target+'.sha256');
        verified.set(asset.id,await stamp(target));
      } catch (error) {
        throw Error(error.stderr?.trim() || (error.code === 'ENOENT' ? 'Helper AVFoundation absent.' : error.message));
      } finally { await Promise.all([fs.rm(tmp,{force:true}),fs.rm(tmp+'.sha256',{force:true})]); }
    });
    pending.set(asset.id,task);queue=task.catch(()=>{});
    task.then(()=>pending.delete(asset.id),()=>pending.delete(asset.id));
    return task;
  }
  return {file,prepare,async close(){ controller.abort();await queue; }};
}
module.exports={ createPlayoutProxy };
