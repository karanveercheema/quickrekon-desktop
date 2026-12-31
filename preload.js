const { contextBridge, ipcRenderer } = require('electron');
let openUnit = null;
ipcRenderer.on('open-unit', (e, id) => openUnit?.(id));
contextBridge.exposeInMainWorld('desktop', {
  show: () => ipcRenderer.send('show'),
  alert: (n) => ipcRenderer.send('alert', { id: n.id, title: n.title, body: n.body, vehicle_id: n.vehicle_id }),
  onOpenUnit: (f) => { openUnit = f; },
});
