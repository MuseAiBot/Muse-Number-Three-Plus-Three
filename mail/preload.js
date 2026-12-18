'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// Only this narrow mail API crosses into the renderer. No Node, no ipcRenderer itself.
function on(channel, fn) {
  const h = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
}
contextBridge.exposeInMainWorld('mail', {
  getState: () => ipcRenderer.invoke('mail:state:get'),
  addAccount: (serviceId) => ipcRenderer.invoke('mail:account:add', serviceId),
  renameAccount: (id, label) => ipcRenderer.invoke('mail:account:rename', id, label),
  deleteAccount: (id) => ipcRenderer.invoke('mail:account:delete', id),
  // value: true/false override, null = follow global dark mode
  setAccountDarkMode: (id, value) => ipcRenderer.invoke('mail:account:setDarkMode', id, value),
  addCustomService: (name, url) => ipcRenderer.invoke('mail:service:addCustom', name, url),
  setUi: (patch) => ipcRenderer.invoke('mail:ui:set', patch),
  setLayout: (rects) => ipcRenderer.invoke('mail:view:layout', rects),
  viewAction: (accountId, action) => ipcRenderer.invoke('mail:view:action', accountId, action),
  clearSurfSession: () => ipcRenderer.invoke('mail:surf:clearSession'),
  checkForUpdate: () => ipcRenderer.invoke('mail:update:check'),
  openExternal: (url) => ipcRenderer.invoke('mail:app:openExternal', url),
  onState: (fn) => on('mail:state:changed', fn),
  onDownload: (fn) => on('mail:download:done', fn),
  onShortcut: (fn) => on('mail:shortcut', fn),
  onPaneError: (fn) => on('mail:pane:error', fn),
});
