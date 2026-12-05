'use strict';

const path = require('node:path');
const { BrowserWindow, ipcMain } = require('electron');

// Only this webContents and its main frame own the decoder. HTTP monitors cannot ACK a CUE.
async function openDeckOutput(server, baseURL) {
  const view = new BrowserWindow({
    width: 1920, height: 1080, useContentSize: true, show: false, frame: false,
    transparent: true, backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'deck-preload.cjs'), offscreen: true,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
      nodeIntegration: false, contextIsolation: true, sandbox: true, zoomFactor: 1
    }
  });
  const contents = view.webContents;
  const page = baseURL + '/deck-output.html';
  let image = null, preview = null, expected = null, handle = null, closed = false, reloadTimer, failures = 0;
  let nextExpected = null, nextPreview = null;
  function authorized(event) {
    return event.sender === contents && event.senderFrame === contents.mainFrame && event.senderFrame.url === page;
  }
  function report(event, message) {
    if (!handle || !authorized(event)) return;
    if (message.type === 'ready') {
      const matched = message.nextId ? nextExpected?.nextId === message.nextId && nextExpected.sessionId === message.sessionId :
        expected?.generation === message.generation && expected?.sessionId === message.sessionId;
      if (!matched) return;
      const { previewBytes, ...ack } = message;
      if (!(previewBytes instanceof Uint8Array) || previewBytes.byteLength > 512 * 1024) return;
      const png = Buffer.from(previewBytes);
      if (!png.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return;
      if (message.nextId) nextPreview = png;
      else preview = png;
      handle.report(ack);
    } else {
      if (message.type === 'error') { if (message.nextId) nextPreview = null; else preview = null; }
      handle.report(message);
    }
  }
  function online(event) {
    if (authorized(event) && !handle) {
      contents.setAudioMuted(false);
      handle = server.playout.attachDecoder(command => {
        const standby = command.type === 'prepareNext';
        if (standby) { nextExpected = command; nextPreview = null; }
        if (command.type === 'cancelNext' && command.nextId === nextExpected?.nextId) { nextExpected = null; nextPreview = null; }
        if (command.type === 'adopt') { nextExpected = null; nextPreview = null; }
        if (['prepare','adopt','stop'].includes(command.type)) {
          expected = command.type === 'stop' ? null : command;
          preview = null;
        }
        const asset = (standby || command.type === 'prepare') && server.playout.library?.find(command.assetId);
        if (asset?.mime === 'video/quicktime' && server.proxies) {
          const current = () => (standby ? nextExpected : expected) === command && !!handle;
          server.proxies.file(asset).then(file => {
            if (!current()) return;
            if (!file) throw Error('Dérivé MOV absent ou altéré. Préparer le fichier dans la bibliothèque vidéo.');
            contents.send('graphx:deck-command',{...command,url:'/api/v2/playout-proxy/'+asset.id});
          }).catch(error => {
            if (current()) handle.report({type:'error',sessionId:command.sessionId,generation:command.generation,
              ...(standby ? {nextId:command.nextId} : {}),message:error.message});
          });
        } else contents.send('graphx:deck-command', command);
      });
    }
  }
  function disconnect() {
    image = preview = expected = nextExpected = nextPreview = null;
    const previous = handle;
    handle = null;
    previous?.disconnect();
  }
  function reconnect() {
    disconnect();
    if (closed || contents.isDestroyed()) return;
    contents.setAudioMuted(true);
    clearTimeout(reloadTimer);
    // Reattach a fresh, empty decoder. The backend invalidated CUE and never replays a previous GO.
    if (++failures <= 3) reloadTimer = setTimeout(() => {
      if (!closed && !contents.isDestroyed()) void view.loadURL(page).catch(reconnect);
    }, failures * 750);
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(reloadTimer);
    disconnect();
    ipcMain.removeListener('graphx:deck-online', online);
    ipcMain.removeListener('graphx:deck-event', report);
    if (!view.isDestroyed()) view.destroy();
  }
  ipcMain.on('graphx:deck-online', online);
  ipcMain.on('graphx:deck-event', report);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) disconnect();
  });
  contents.on('render-process-gone', reconnect);
  contents.on('unresponsive', () => {
    if (!closed && !contents.isDestroyed()) {
      contents.setAudioMuted(true);
      disconnect();
      contents.forcefullyCrashRenderer();
    }
  });
  view.on('closed', close);
  contents.setFrameRate(60);
  contents.on('paint', (_event, _dirty, frame) => {
    if (handle && frame.getSize().width === 1920 && frame.getSize().height === 1080) image = frame;
  });
  try {
    await view.loadURL(page);
    contents.startPainting();
  } catch (error) { close(); throw error; }
  return {
    get image() { return image; },
    get preview() { return preview; },
    get nextPreview() { return nextPreview; },
    get window() { return view; },
    close
  };
}

module.exports = { openDeckOutput };
