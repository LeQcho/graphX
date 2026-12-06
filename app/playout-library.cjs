'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isWebM } = require('./media.cjs');

const FORMATS = new Map([['video/webm', 'webm'], ['video/mp4', 'mp4'], ['video/quicktime', 'mov']]);
const MAX_BYTES = 8 * 1024 ** 3;
const MAX_ASSETS = 500;

function fault(status, message) {
  return Object.assign(new Error(message), { status });
}

function label(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || /[\x00-\x1f]/.test(value)) {
    throw fault(422, 'Nom vide ou invalide.');
  }
  return value.trim();
}

function filing(value) {
  const result = {};
  for (const key of ['folder', 'category']) {
    if (value[key] !== undefined && value[key] !== '') result[key] = label(value[key]);
  }
  return result;
}

function trimSettings(input, base = { inMs: 0, outMs: null, hold: true, loop: false }) {
  const { inMs, outMs, hold, loop, clipGain = 1, fadeInMs = 0, fadeOutMs = 0, layerPolicies } = { ...base, ...input };
  if (!Number.isSafeInteger(inMs) || inMs < 0 ||
      !(outMs === null || (Number.isSafeInteger(outMs) && outMs > inMs)) ||
      typeof hold !== 'boolean' || typeof loop !== 'boolean' || !Number.isFinite(clipGain) || clipGain < 0 || clipGain > 2) {
    throw fault(422, 'Points IN/OUT ou options de fin invalides.');
  }
  for (const ms of [fadeInMs, fadeOutMs]) {
    if (!Number.isSafeInteger(ms) || ms < 0 || (outMs !== null && ms > outMs - inMs))
      throw fault(422, 'Chaque fondu doit être une durée entière en ms comprise dans les points IN/OUT.');
  }
  if(layerPolicies!==undefined && (!Array.isArray(layerPolicies) || layerPolicies.length!==8 ||
    !Array.from(layerPolicies).every(v=>['keep','hide','remove'].includes(v))))throw fault(422,'Choisir une politique pour chacune des huit couches.');
  return { inMs, outMs, hold, loop, clipGain, fadeInMs, fadeOutMs, ...(layerPolicies!==undefined?{layerPolicies:[...layerPolicies]}:{}) };
}

function validContainer(mime, header) {
  const signature = header.toString('ascii', 4, 8);
  return mime === 'video/webm' ? isWebM(header) : header.length >= 12 &&
    (signature === 'ftyp' || (mime === 'video/quicktime' && ['moov', 'mdat', 'wide', 'free'].includes(signature)));
}

function emptyLibrary() {
  return { version: 1, assets: [], playlists: [{ id: 'default', name: 'Principale', ids: [], mode: 'manual' }], selectedPlaylistId: 'default' };
}

function validate(data) {
  if (!data || data.version !== 1 || !Array.isArray(data.assets) || data.assets.length > MAX_ASSETS ||
      !Array.isArray(data.playlists) || !data.playlists.length || data.playlists.length > 100) throw Error('Index vidéo invalide.');
  const ids = new Set();
  const assets = data.assets.map(asset => {
    if (typeof asset?.id !== 'string' || !/^[a-f0-9]{64}$/.test(asset.id) || !FORMATS.has(asset.mime) || ids.has(asset.id) ||
        !Number.isSafeInteger(asset.bytes) || asset.bytes < 1 || asset.bytes > MAX_BYTES) throw Error('Index média invalide.');
    ids.add(asset.id);
    return { id:asset.id, name:label(asset.name), mime:asset.mime, bytes:asset.bytes,
      url:'/api/v2/assets/' + asset.id, ...trimSettings(asset), ...filing(asset) };
  });
  const lists = new Set();
  const playlists = data.playlists.map(list => {
    if (typeof list?.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(list.id) || lists.has(list.id) ||
        !['manual', 'next'].includes(list.mode) || !Array.isArray(list.ids) || list.ids.length > 1000 ||
        list.ids.some(id => !ids.has(id))) throw Error('Playlist invalide.');
    lists.add(list.id);
    return { id:list.id, name:label(list.name), ids:list.ids, mode:list.mode,
      ...(list.group ? {group:label(list.group)} : {}) };
  });
  if (!lists.has(data.selectedPlaylistId)) throw Error('Playlist sélectionnée introuvable.');
  const extra = data.stingerRules === undefined ? {} : {stingerRules:require('./stinger-rules.cjs').normalizeRules(data.stingerRules,ids,lists)};
  return { version:1, assets, playlists, selectedPlaylistId:data.selectedPlaylistId, ...extra };
}

class PlayoutLibrary {
  constructor(profile) {
    this.dir = path.join(profile, 'playout');
    this.indexPath = path.join(this.dir, 'library.json');
    this.data = emptyLibrary();
    this.queue = Promise.resolve();
    this.writable = true;
    this.verified = new Map();
    this.removing = new Set();
    for (const file of [this.indexPath, this.indexPath + '.bak']) {
      try {
        this.data = validate(JSON.parse(fs.readFileSync(file, 'utf8')));
        this.writable = true;
        if (file !== this.indexPath) this.notice = 'Index vidéo récupéré depuis sa sauvegarde.';
        return;
      } catch (error) {
        if (error.code !== 'ENOENT') {
          this.writable = false;
          this.notice = 'Index vidéo illisible. Restaurer une copie du dossier playout.';
        }
      }
    }
  }

  get selected() { return this.data.playlists.find(list => list.id === this.data.selectedPlaylistId); }
  find(id) { return this.removing.has(id) ? undefined : this.data.assets.find(asset => asset.id === id); }
  file(asset) { return path.join(this.dir, asset.id + '.' + FORMATS.get(asset.mime)); }

  stamp(asset) {
    const stat = fs.statSync(this.file(asset), { bigint:true, throwIfNoEntry:false });
    if (!stat?.isFile() || stat.size !== BigInt(asset.bytes)) throw fault(422, 'Fichier vidéo absent ou modifié. Réimporte le média.');
    return [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('/');
  }

  async verify(asset, stamp, signal) {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(this.file(asset), {signal})) hash.update(chunk);
    if (hash.digest('hex') !== asset.id || this.stamp(asset) !== stamp) throw fault(422, 'Empreinte du fichier vidéo incorrecte. Réimporte le média.');
    this.verified.set(asset.id,stamp);
  }

  update(mutate, { recovery = false, beforeCommit } = {}) {
    const run = this.queue.then(async () => {
      if (!this.writable && !recovery) throw fault(409, this.notice);
      const draft = structuredClone(this.data);
      const result = await mutate(draft);
      const next = validate(draft);
      await fs.promises.mkdir(this.dir, { recursive: true });
      const tmp = this.indexPath + '.tmp';
      await fs.promises.writeFile(tmp, JSON.stringify(next), { mode: 0o600 });
      // Never replace a known-good backup with an index that failed to load.
      let previous;
      try { previous = await fs.promises.readFile(this.indexPath); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (previous) {
        try { validate(JSON.parse(previous)); }
        catch { previous = null; }
      }
      if (previous) {
        await fs.promises.writeFile(this.indexPath + '.bak.tmp', previous, { mode: 0o600 });
        await fs.promises.rename(this.indexPath + '.bak.tmp', this.indexPath + '.bak');
      }
      beforeCommit?.();
      await fs.promises.rename(tmp, this.indexPath);
      this.data = next;
      this.writable = true;
      this.notice = null;
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async import(stream, mime, filename, length, replaceId = null) {
    if (!FORMATS.has(mime)) throw fault(415, 'Choisis un fichier WebM, MP4 ou MOV.');
    if (replaceId !== null && !this.find(replaceId)) throw fault(404, 'Original à relocaliser introuvable.');
    const name = label(filename);
    if (length > MAX_BYTES) throw fault(413, 'Vidéo limitée à 8 Gio.');
    await fs.promises.mkdir(this.dir, { recursive: true });
    const temp = path.join(this.dir, '.import-' + randomUUID());
    const file = await fs.promises.open(temp, 'wx', 0o600);
    const hash = createHash('sha256');
    let bytes = 0, header = Buffer.alloc(0);
    try {
      try {
        for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) throw fault(413, 'Vidéo limitée à 8 Gio.');
          if (header.length < 4096) header = Buffer.concat([header, chunk.subarray(0, 4096 - header.length)]);
          hash.update(chunk);
          await file.writeFile(chunk);
        }
      } finally { await file.close(); }
      if (!validContainer(mime,header)) throw fault(422, 'Le conteneur ne correspond pas au type vidéo.');
      const id = hash.digest('hex');
      if (replaceId !== null && id !== replaceId) throw fault(422, 'Empreinte différente. Choisis une copie identique à l’original.');
      const asset = { id, name, mime, bytes, url: '/api/v2/assets/' + id, ...trimSettings({}) };
      return await this.update(async next => {
        let known = next.assets.find(item => item.id === id);
        if (replaceId !== null && (!known || known.mime !== mime)) throw fault(409, 'La référence ou le type du média a changé.');
        if (!known) {
          if (next.assets.length >= MAX_ASSETS) throw fault(409, 'Bibliothèque limitée à 500 médias.');
          next.assets.push(asset);
          known = asset;
        }
        // Do not exchange the inode under a decoder reading a healthy copy.
        let retained = false;
        try { retained = this.verified.get(id) === this.stamp(known); } catch {}
        if (!retained) await fs.promises.rename(temp, this.file(known));
        this.verified.set(id,this.stamp(known));
        return known;
      });
    } finally { await fs.promises.rm(temp, { force: true }); }
  }
}

module.exports = { PlayoutLibrary, FORMATS, fault, label, filing, trimSettings, validate, validContainer };
