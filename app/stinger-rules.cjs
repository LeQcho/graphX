'use strict';

const blank = () => ({ project:{}, playlists:{}, clips:{} });
const validKey = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) &&
  !['constructor','prototype','__proto__'].includes(id);

function rule(value, assets) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.assetId !== 'string') throw Error('Règle de stinger invalide.');
  if (value.assetId === '') return {assetId:'',cutMs:0,startMs:0,endMs:null};
  if (!assets.has(value.assetId)) throw Error('Master de stinger absent de la bibliothèque.');
  const {assetId,cutMs,startMs=0,endMs=null} = value;
  if (![startMs,cutMs].every(n=>Number.isSafeInteger(n) && n>=0 && n<=600000) || cutMs<startMs ||
      (endMs!==null && (!Number.isSafeInteger(endMs) || endMs<=cutMs || endMs>600000))) {
    throw Error('Vérifier IN ≤ CUT < OUT pour ce stinger.');
  }
  const {sound=false,soundGain=1}=value;
  if (typeof sound!=='boolean'||!Number.isFinite(soundGain)||soundGain<0||soundGain>2) throw Error('Gain sonore de stinger invalide.');
  return {assetId,cutMs,startMs,endMs,...(sound?{sound:true,soundGain}:{})};
}

function normalizeRules(input, assets, playlists) {
  const clean = blank();
  if (input === undefined) return clean;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Règles de stingers invalides.');
  function pair(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Transitions attendues.');
    const result = {};
    for (const dir of ['in','out']) if (Object.hasOwn(value,dir)) result[dir] = rule(value[dir],assets);
    return result;
  }
  clean.project = pair(input.project || {});
  for (const [field, targets] of [['clips',assets],['playlists',playlists]]) {
    const group=input[field] || {};
    if (typeof group !== 'object' || Array.isArray(group)) throw Error('Portée des règles invalide.');
    for (const [id, entry] of Object.entries(group)) {
      if (!validKey(id) || !targets.has(id)) throw Error('Référence de stinger inconnue.');
      clean[field][id] = pair(entry);
    }
  }
  return clean;
}

function editRule(index, {scope, target, direction, selection, previous}) {
  if (!['in','out'].includes(direction)) throw Error('Direction du stinger inconnue.');
  const assets = new Set(index.assets.map(a=>a.id)), lists = new Set(index.playlists.map(p=>p.id));
  const rules = normalizeRules(index.stingerRules,assets,lists);
  let group;
  if (scope === 'project') group=rules.project;
  else if (['clip','playlist'].includes(scope)) {
    const map=scope==='clip'?rules.clips:rules.playlists;
    if (!validKey(target) || !(scope==='clip'?assets:lists).has(target)) throw Error('Cible de la règle inconnue.');
    group=map[target] ||= {};
  } else throw Error('Portée de la règle inconnue.');
  if (previous !== undefined) {
    const expected=previous===null?null:rule(previous,assets);
    if (JSON.stringify(group[direction] ?? null)!==JSON.stringify(expected)) throw Error('Cette transition a été modifiée. Recharger ses valeurs.');
  }
  if (selection === null) delete group[direction];
  else group[direction]=rule(selection,assets);
  if (!Object.keys(group).length && scope!=='project') delete (scope==='clip'?rules.clips:rules.playlists)[target];
  index.stingerRules=rules;
}

function resolved(rules, deck, direction, fallback) {
  const fromPlaylist = !Array.isArray(deck.playlist) || deck.playlist.includes(deck.assetId);
  const playlistRule = fromPlaylist ? rules?.playlists?.[deck.selectedPlaylistId]?.[direction] : null;
  const item = rules?.clips?.[deck.assetId]?.[direction] ?? playlistRule ??
    rules?.project?.[direction];
  if (item) return item;
  const entry = direction === 'in';
  return {assetId:fallback[entry?'entryAsset':'exitAsset'],cutMs:fallback[entry?'entryCutMs':'exitCutMs'],startMs:0,endMs:null};
}

module.exports={ blank, editRule, normalizeRules, resolved };
