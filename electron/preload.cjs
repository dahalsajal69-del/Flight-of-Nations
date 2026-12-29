const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('flightStream', {
  getStatus: () => ipcRenderer.invoke('stream:status'),
  start: (config) => ipcRenderer.invoke('stream:start', config),
  sendChunk: (chunk) => ipcRenderer.send('stream:chunk', chunk),
  stop: () => ipcRenderer.invoke('stream:stop'),
  onStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('stream:status-changed', listener);
    return () => ipcRenderer.removeListener('stream:status-changed', listener);
  },
});
