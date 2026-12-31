const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('toast', { click: (how) => ipcRenderer.send('toast-click', how) });
