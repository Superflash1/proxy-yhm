const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  getConfig: () => ipcRenderer.invoke('config:get'),

  getBookmarks: () => ipcRenderer.invoke('bookmarks:get'),
  addBookmark: (payload) => ipcRenderer.invoke('bookmarks:add', payload),
  deleteBookmark: (payload) => ipcRenderer.invoke('bookmarks:delete', payload),

  navigate: (url) => ipcRenderer.invoke('browser:navigate', url),

  onNavigate: (handler) => ipcRenderer.on('navigate', (_event, url) => handler(url)),
  onConnectionStatus: (handler) => ipcRenderer.on('connection-status', (_event, payload) => handler(payload)),
  onDownloadStarted: (handler) => ipcRenderer.on('download-started', (_event, payload) => handler(payload)),
  onDownloadProgress: (handler) => ipcRenderer.on('download-progress', (_event, payload) => handler(payload)),
  onDownloadDone: (handler) => ipcRenderer.on('download-done', (_event, payload) => handler(payload)),
});
