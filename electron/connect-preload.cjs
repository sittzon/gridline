// The connect window's only way out of its page: list, forget and pick servers (main.cjs handles them).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gridline', {
  servers: () => ipcRenderer.invoke('gl:servers'),
  connect: (target) => ipcRenderer.invoke('gl:connect', target),
  forget: (url) => ipcRenderer.invoke('gl:forget', url),
  setLan: (on) => ipcRenderer.invoke('gl:lan', on),
  onChanged: (fn) => ipcRenderer.on('gl:changed', () => fn()),
});
