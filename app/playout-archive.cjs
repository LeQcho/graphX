'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const { createHash } = require('node:crypto');
const { validate, validContainer, fault } = require('./playout-library.cjs');

const MAGIC = Buffer.from('GRAPHX-PLAYOUT-2\n');
const MAX_INDEX = 4 * 1024 ** 2;
const MAX_ARCHIVE = 32 * 1024 ** 3;

function checkSize(index, bytes) {
  const size = MAGIC.length + 4 + bytes + index.assets.reduce((n, a) => n + a.bytes, 0);
  if (size > MAX_ARCHIVE) throw fault(413, 'Archive playout limitée à 32 Gio.');
  return size;
}

async function exportPlayout(res, library) {
  const index = structuredClone(library.data);
  const bytes = Buffer.from(JSON.stringify(index));
  if (bytes.length > MAX_INDEX) throw fault(413, 'Index de bibliothèque trop volumineux.');
  const size = checkSize(index, bytes.length);
  for (const asset of index.assets) {
    const stat = await fs.promises.stat(library.file(asset));
    if (!stat.isFile() || stat.size !== asset.bytes) throw fault(422, 'Média absent ou modifié : ' + asset.name);
  }
  async function* output() {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    yield MAGIC; yield length; yield bytes;
    for (const asset of index.assets) yield* fs.createReadStream(library.file(asset));
  }
  res.writeHead(200, { 'Content-Type':'application/octet-stream','Content-Length':size,'Cache-Control':'no-store',
    'Content-Disposition':'attachment; filename="GraphX-Playout.gxplayout"' });
  await pipeline(Readable.from(output()), res);
}

async function importPlayout(stream, library, assertCurrent) {
  const iter = stream.iterator({ destroyOnReturn:false });
  let pending = Buffer.alloc(0);
  async function* consume(count) {
    while (count > 0) {
      if (!pending.length) {
        const { value, done } = await iter.next();
        if (done) throw fault(422, 'Archive playout tronquée.');
        pending = value;
      }
      const n = Math.min(count, pending.length);
      const chunk = pending.subarray(0,n);
      pending = pending.subarray(n);
      count -= n;
      yield chunk;
    }
  }
  async function read(count) {
    const chunks = [];
    for await (const chunk of consume(count)) chunks.push(chunk);
    return Buffer.concat(chunks, count);
  }
  if (!(await read(MAGIC.length)).equals(MAGIC)) throw fault(422, 'Format d’archive playout inconnu.');
  const length = (await read(4)).readUInt32BE();
  if (length <= 0 || length > MAX_INDEX) throw fault(422, 'Index d’archive playout invalide.');
  let index;
  try { index = validate(JSON.parse(await read(length))); } catch { throw fault(422, 'Index d’archive playout invalide.'); }
  checkSize(index,length);
  await fs.promises.mkdir(library.dir,{recursive:true});
  const stage = await fs.promises.mkdtemp(path.join(library.dir,'.restore-'));
  try {
    for (const asset of index.assets) {
      const file = await fs.promises.open(path.join(stage,asset.id),'wx',0o600);
      const hash = createHash('sha256');
      let header=Buffer.alloc(0);
      try {
        for await (const chunk of consume(asset.bytes)) {
          if(header.length<4096) header=Buffer.concat([header,chunk.subarray(0,4096-header.length)]);
          hash.update(chunk); await file.writeFile(chunk);
        }
      } finally { await file.close(); }
      if(hash.digest('hex')!==asset.id || !validContainer(asset.mime,header)) throw fault(422,'Média d’archive corrompu : '+asset.name);
    }
    if (pending.length || !(await iter.next()).done) throw fault(422,'Données inattendues après l’archive playout.');
    assertCurrent();
    // Files are content-addressed. Only publish the new catalogue once it can resolve all of its media.
    for(const asset of index.assets) await fs.promises.rename(path.join(stage,asset.id),library.file(asset));
    await library.update(draft => { assertCurrent(); delete draft.stingerRules; Object.assign(draft,index); }, { recovery:true, beforeCommit:assertCurrent });
  } finally { await fs.promises.rm(stage,{recursive:true,force:true}); }
}

module.exports={exportPlayout,importPlayout};
