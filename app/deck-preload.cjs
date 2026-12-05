'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('graphxDeck', {
  listen(handler) {
    ipcRenderer.on('graphx:deck-command', (_event, command) => handler(command));
  },
  report(event) { ipcRenderer.send('graphx:deck-event', event); },
  embeddedPCM(packet) { ipcRenderer.send('graphx:embedded-pcm', packet); },
  onStage(handler) { ipcRenderer.on('graphx:deck-stage',(_event,message)=>handler(message)); },
  stageReport(result) { ipcRenderer.send('graphx:deck-staged',result); },
  onSound(handler) { ipcRenderer.on('graphx:stinger-sound',(_event,message)=>handler(message)); },
  soundReport(result) { ipcRenderer.send('graphx:stinger-sound-report',result); },
  online() { ipcRenderer.send('graphx:deck-online'); }
});
