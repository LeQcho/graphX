'use strict';

const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

// The live renderer only reads fully published sequences. A GET never launches a transcode.
function createStingerCache({ library }) {
  const cached = new Map(), pending = new Map();
  const shutdown = new AbortController();
  let directory, queue = Promise.resolve();
  function prepare(asset) {
    if (shutdown.signal.aborted) return Promise.reject(Error('Cache de stingers arrêté.'));
    if (!asset || asset.mime !== 'video/quicktime' || library.find(asset.id)?.id !== asset.id) return Promise.reject(Error('Stinger MOV inconnu.'));
    if (pending.has(asset.id)) return pending.get(asset.id);
    const task = queue.then(async () => {
      shutdown.signal.throwIfAborted();
      const stamp = library.stamp(asset);
      const old = cached.get(asset.id);
      if (old?.stamp === stamp) { cached.delete(asset.id); cached.set(asset.id,old); return old.manifest; }
      await library.verify(asset, stamp, shutdown.signal);
      if (!directory) directory = await fs.mkdtemp(path.join(os.tmpdir(), 'graphx-stingers-'));
      const stage = await fs.mkdtemp(path.join(directory, 'seq-'));
      try {
        const bin = process.resourcesPath && require('electron').app?.isPackaged ?
          path.join(process.resourcesPath,'bin/graphx-avframes') : path.resolve(__dirname, '../build/graphx-avframes');
        await exec(bin, ['--stinger',library.file(asset),stage], { signal:shutdown.signal, timeout:90000,maxBuffer:16384 });
        const manifest = JSON.parse(await fs.readFile(path.join(stage,'manifest.json'),'utf8'));
        if (library.stamp(asset) !== stamp) throw Error('Le stinger a changé pendant la préparation.');
        if (old) { cached.delete(asset.id); await fs.rm(old.dir,{recursive:true,force:true}); }
        while (cached.size >= 4) {
          const [id, victim] = cached.entries().next().value;
          cached.delete(id);
          await fs.rm(victim.dir,{recursive:true,force:true});
        }
        cached.set(asset.id,{stamp,dir:stage,manifest});
        return manifest;
      } catch (error) {
        await fs.rm(stage,{recursive:true,force:true});
        throw Error(error.stderr?.trim() || (error.code === 'ENOENT' ? 'Helper AVFoundation absent.' : error.message));
      }
    });
    pending.set(asset.id,task);
    queue = task.catch(()=>{});
    task.then(()=>pending.delete(asset.id),()=>pending.delete(asset.id));
    return task;
  }
  async function serve(req,res,pathname) {
    const match = /^\/api\/v2\/stingers\/([a-f0-9]{64})\/(manifest\.json|(?:0|[1-9][0-9]{0,2})\.png)$/.exec(pathname);
    const value = match && cached.get(match[1]);
    if (req.method !== 'GET' || !value || (match[2] !== 'manifest.json' && Number.parseInt(match[2],10) >= value.manifest.frames.length)) {
      res.writeHead(404,{'Cache-Control':'no-store'});res.end();return;
    }
    const file = path.join(value.dir,match[2]);
    const stat = await fs.stat(file);
    res.writeHead(200,{'Content-Type':match[2] === 'manifest.json' ? 'application/json' : 'image/png','Content-Length':stat.size,'Cache-Control':'no-store'});
    await pipeline(createReadStream(file),res).catch(error=>{ if (!res.destroyed) throw error; });
  }
  return { prepare, serve, async close() {
    shutdown.abort();await queue;
    if (directory) await fs.rm(directory,{recursive:true,force:true});
    cached.clear();
  }};
}
module.exports = { createStingerCache };
