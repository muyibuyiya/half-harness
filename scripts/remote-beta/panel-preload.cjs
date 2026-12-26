const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pilot', {
  onState: (fn) => ipcRenderer.on('pilot:state', (_, s) => fn(s)),
  onChoices: (fn) => ipcRenderer.on('pilot:choices', (_, items) => fn(items)),
  act: (action, arg) => ipcRenderer.send('pilot:action', action, arg),
});
