const el = id => document.getElementById(id);
const listOptions = values => [...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr')).map(v=>new Option(v,v));

export function installCatalog({state,selected,online,command,notify,importFiles}) {
  let assetKey, listKey, choices, request, identity, thumb, relinkTarget, dragged;
  const image = el('source-thumbnail'), details = el('catalog-inspector');

  function cancelPreview() {
    request?.abort(); request = null;
    if (thumb) { thumb.removeAttribute('src'); thumb.load(); thumb = null; }
    image.hidden = true; image.removeAttribute('src');
  }
  async function inspect() {
    const asset = selected(), session = state()?.sessionId;
    const target = details.open && online() && asset ? session+'/'+asset.id : '';
    if (identity === target) return;
    identity = target; cancelPreview();
    el('source-metadata').textContent = '';
    if (!target) return;
    const controller = request = new AbortController();
    el('source-metadata').textContent = 'Lecture du fichier source…';
    try {
      const response = await fetch(asset.url+'/metadata', {signal:controller.signal,cache:'no-store'});
      const data = await response.json();
      if (identity !== target || controller.signal.aborted) return;
      if (!response.ok) throw Error(data.error || 'Analyse indisponible.');
      const info = [data.codec, data.width && data.height && data.width+' × '+data.height,
        data.nominalFps && data.nominalFps.toLocaleString('fr',{maximumFractionDigits:3})+' i/s nominales',
        data.durationMs && (data.durationMs/1000).toLocaleString('fr',{maximumFractionDigits:3})+' s'];
      for (const track of data.audio) info.push([track.codec, track.channels+' ch.', track.sampleRate+' Hz'].filter(Boolean).join(' '));
      if (!data.audio.length) info.push('Sans piste audio');
      el('source-metadata').textContent = info.filter(Boolean).join(' · ');
      if (data.thumbnail) { image.src = data.thumbnail; image.hidden = false; return; }
      // Only the open inspector decodes a silent thumbnail for WebM.
      const video = thumb = document.createElement('video');
      video.muted = true; video.preload = 'auto'; video.playsInline = true;
      const finish = () => {
        if (thumb !== video) return;
        clearTimeout(timeout); video.removeAttribute('src'); video.load(); thumb = null;
      };
      const timeout = setTimeout(finish, 4000);
      video.onerror = finish;
      video.onloadeddata = () => {
        if (thumb !== video) return;
        video.onloadeddata = null;
        const time = Math.min(1,video.duration/2);
        if (Number.isFinite(time) && time > 0) { video.onseeked = capture; video.currentTime = time; }
        else capture();
      };
      function capture() {
        if (thumb !== video || identity !== target) return;
        const canvas = document.createElement('canvas');
        const ratio = Math.min(240/video.videoWidth,135/video.videoHeight,1);
        canvas.width = Math.max(1,Math.round(video.videoWidth*ratio));
        canvas.height = Math.max(1,Math.round(video.videoHeight*ratio));
        try {
          canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
          image.src = canvas.toDataURL('image/png'); image.hidden = false;
        } finally { finish(); }
      }
      video.src = asset.url;
    } catch (error) {
      if (!controller.signal.aborted && identity === target) el('source-metadata').textContent = error.message;
    }
  }

  details.addEventListener('toggle', inspect);
  el('filing-form').onsubmit = e => {
    e.preventDefault();
    if (selected()) command('asset.organize',{assetId:selected().id,folder:el('media-folder').value.trim(),category:el('media-category').value.trim()});
  };
  el('duplicate-list').onclick = () => {
    if (el('list-form').reportValidity()) command('playlist.duplicate',{playlistId:state().selectedPlaylistId,name:el('list-name').value.trim()});
  };
  el('list-group-form').onsubmit = e => {
    e.preventDefault(); command('playlist.group',{playlistId:state().selectedPlaylistId,group:el('list-group').value.trim()});
  };
  el('relink').onclick = () => {
    if (!selected()) return;
    relinkTarget = {id:selected().id,session:state().sessionId}; el('relink-file').click();
  };
  el('relink-file').onchange = async () => {
    const file = el('relink-file').files[0]; el('relink-file').value = '';
    if (!file || !relinkTarget) return;
    if (!online() || state().sessionId !== relinkTarget.session || selected()?.id !== relinkTarget.id) {
      notify('Le média sélectionné ou la session a changé.',true); return;
    }
    await importFiles([file],relinkTarget.id); identity = null; void inspect();
  };
  const panel = el('library-panel');
  panel.ondragover = e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } };
  panel.ondrop = e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); if (online()) importFiles([...e.dataTransfer.files]); } };
  const queue = el('playlist');
  queue.ondragstart = e => {
    const row = e.target.closest('li[data-index]');
    if (!online() || !row) return;
    dragged = {session:state().sessionId, playlist:state().selectedPlaylistId, ids:[...state().playlist], index:Number(row.dataset.index)};
    e.dataTransfer.setData('text/plain',row.dataset.index); e.dataTransfer.effectAllowed = 'move';
  };
  queue.ondragend = () => { dragged = null; };
  queue.ondragover = e => { if (dragged) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } };
  queue.ondrop = e => {
    if (!dragged) return;
    e.preventDefault();
    const drag = dragged; dragged = null;
    const row = e.target.closest('li[data-index]');
    if (!row || !online() || drag.session !== state().sessionId || drag.playlist !== state().selectedPlaylistId) return;
    const target = Number(row.dataset.index);
    if (target === drag.index) return;
    const ids = [...drag.ids];
    ids.splice(target,0,...ids.splice(drag.index,1));
    command('playlist.set',{playlistId:drag.playlist,ids,expectedIds:drag.ids});
  };
  return function refresh(available) {
    const asset = selected(), deck = state(), list = deck?.playlists.find(p=>p.id === deck.selectedPlaylistId);
    const currentAsset = JSON.stringify([deck?.sessionId,asset?.id,asset?.folder,asset?.category]);
    if (currentAsset !== assetKey) {
      assetKey = currentAsset; el('media-folder').value = asset?.folder || ''; el('media-category').value = asset?.category || '';
    }
    const currentList = JSON.stringify([deck?.sessionId,list?.id,list?.group]);
    if (currentList !== listKey) { listKey = currentList; el('list-group').value = list?.group || ''; }
    const assets = deck?.assets || [];
    const folders = assets.map(a=>a.folder), categories = assets.map(a=>a.category);
    const currentChoices = JSON.stringify([folders,categories]);
    if (currentChoices !== choices) {
      choices = currentChoices;
      el('known-folders').replaceChildren(...listOptions(folders)); el('known-categories').replaceChildren(...listOptions(categories));
    }
    const following = list?.ids[(deck?.playlistCursor ?? -1)+1];
    el('next-asset').textContent = following ? 'Suivant · '+(assets.find(a=>a.id===following)?.name || 'Média indisponible') : '';
    for (const id of ['file-media','relink']) el(id).disabled = !available || !asset;
    for (const id of ['duplicate-list','group-list']) el(id).disabled = !available || !list;
    void inspect();
  };
}
