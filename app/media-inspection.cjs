'use strict';

const {execFile} = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const {promisify} = require('node:util');
const exec = promisify(execFile);

// A Matroska header stores Info and Tracks ahead of the first media cluster.
// Read a bounded prefix. Missing optional fields remain unknown.
async function describeWebM(file) {
  const fd = await fs.open(file, 'r');
  let header;
  try {
    const bytes = Buffer.alloc(1024 * 1024);
    const read = await fd.read(bytes, 0, bytes.length, 0);
    header = bytes.subarray(0, read.bytesRead);
  } finally { await fd.close(); }

  function vint(position, mask, maximum) {
    const first = header[position];
    if (!first) return null;
    const length = Math.clz32(first) - 23;
    if (length > maximum || position + length > header.length) return null;
    let value = mask ? first & (255 >> length) : first;
    let unknown = mask && value === (255 >> length);
    for (let n = 1; n < length; n++) {
      value = value * 256 + header[position + n];
      unknown = unknown && header[position + n] === 255;
    }
    return {length, value:unknown ? Infinity : value};
  }
  function* elements(start, end) {
    let pos = start;
    while (pos < end) {
      const id = vint(pos, false, 4);
      if (!id) return;
      const size = vint(pos + id.length, true, 8);
      if (!size) return;
      const body = pos + id.length + size.length;
      const next = Math.min(end, body + size.value);
      if (body > end) return;
      yield {id:id.value, start:body, end:next};
      pos = next;
    }
  }
  const children = item => [...elements(item.start, item.end)];
  const uint = item => {
    if (!item || item.end === item.start || item.end - item.start > 8) return undefined;
    let value = 0;
    for (let i = item.start; i < item.end; i++) value = value * 256 + header[i];
    return Number.isSafeInteger(value) ? value : undefined;
  };
  const decimal = item => {
    if (!item) return undefined;
    const size = item.end - item.start;
    const value = size === 8 ? header.readDoubleBE(item.start) : size === 4 ? header.readFloatBE(item.start) : NaN;
    return Number.isFinite(value) ? value : undefined;
  };
  const byID = (items, id) => items.find(entry => entry.id === id);
  const segment = byID([...elements(0, header.length)], 0x18538067);
  if (!segment) throw Error('En-tête WebM illisible.');
  let scale = 1000000, duration, video;
  const audio = [];
  for (const item of elements(segment.start, segment.end)) {
    if (item.id === 0x1f43b675) break;
    if (item.id === 0x1549a966) {
      const info = children(item);
      scale = uint(byID(info, 0x2ad7b1)) ?? scale;
      duration = decimal(byID(info, 0x4489));
    }
    if (item.id !== 0x1654ae6b) continue;
    for (const track of children(item).filter(entry => entry.id === 0xae)) {
      const fields = children(track);
      const codecField = byID(fields, 0x86);
      const codec = codecField && header.toString('utf8', codecField.start, Math.min(codecField.end, codecField.start + 64));
      const kind = uint(byID(fields, 0x83));
      const format = byID(fields, kind === 1 ? 0xe0 : 0xe1);
      if (!format) continue;
      const details = children(format);
      if (kind === 1 && !video) {
        const intervalNs = uint(byID(fields, 0x23e383));
        video = {codec, width:uint(byID(details, 0xb0)), height:uint(byID(details, 0xba))};
        if (intervalNs) video.nominalFps = 1e9 / intervalNs;
      } else if (kind === 2) {
        audio.push({codec, channels:uint(byID(details, 0x9f)) ?? 1, sampleRate:decimal(byID(details, 0xb5)) ?? 8000});
      }
    }
  }
  if (!video?.width || !video?.height) throw Error('Piste vidéo WebM absente de l’en-tête analysé.');
  return {...video, audio, ...(duration > 0 ? {durationMs:duration * scale / 1e6} : {})};
}

function createMediaInspection(library, native) {
  const cache = new Map(), pending = new Map(), controller = new AbortController();
  let queue = Promise.resolve();
  function inspect(asset) {
    const stamp = library.stamp(asset);
    const previous = cache.get(asset.id);
    if (previous?.stamp === stamp) return previous.data;
    const active = pending.get(asset.id);
    if (active?.stamp === stamp) return active.task;
    const task = queue.then(async () => {
      controller.signal.throwIfAborted();
      let data;
      if (asset.mime === 'video/webm') data = await describeWebM(library.file(asset));
      else {
        if (!native || process.platform !== 'darwin') throw Error('Analyse détaillée MP4/MOV disponible sur le moteur macOS.');
        const packaged = process.resourcesPath && require('electron').app?.isPackaged;
        const bin = packaged ? path.join(process.resourcesPath,'bin/graphx-avframes') : path.resolve(__dirname,'../build/graphx-avframes');
        const result = await exec(bin, ['--describe',library.file(asset)], {timeout:15000,maxBuffer:160*1024,signal:controller.signal});
        data = JSON.parse(result.stdout);
      }
      if (library.stamp(asset) !== stamp) throw Error('Le fichier a changé pendant l’analyse.');
      if (cache.size >= 100) cache.delete(cache.keys().next().value);
      cache.set(asset.id, {stamp,data});
      return data;
    });
    pending.set(asset.id, {stamp, task});
    queue = task.catch(()=>{}).finally(()=>{if (pending.get(asset.id)?.task === task) pending.delete(asset.id);});
    return task;
  }
  return {inspect, async close() { controller.abort(); await queue; cache.clear(); }};
}

module.exports = {createMediaInspection, describeWebM};
