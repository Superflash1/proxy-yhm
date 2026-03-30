const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (payload) => ipcRenderer.invoke('config:set', payload),

  getLogs: () => ipcRenderer.invoke('logs:get'),
  clearLogs: () => ipcRenderer.invoke('logs:clear'),
  onAppLog: (handler) => ipcRenderer.on('app-log', (_event, payload) => handler(payload)),

  getBookmarks: () => ipcRenderer.invoke('bookmarks:get'),
  addBookmark: (payload) => ipcRenderer.invoke('bookmarks:add', payload),
  deleteBookmark: (payload) => ipcRenderer.invoke('bookmarks:delete', payload),

  navigate: (url) => ipcRenderer.invoke('browser:navigate', url),

  onNavigate: (handler) => ipcRenderer.on('navigate', (_event, url) => handler(url)),
  onOpenUrl: (handler) => ipcRenderer.on('open-url', (_event, url) => handler(url)),
  onConnectionStatus: (handler) => ipcRenderer.on('connection-status', (_event, payload) => handler(payload)),
  onDownloadStarted: (handler) => ipcRenderer.on('download-started', (_event, payload) => handler(payload)),
  onDownloadProgress: (handler) => ipcRenderer.on('download-progress', (_event, payload) => handler(payload)),
  onDownloadDone: (handler) => ipcRenderer.on('download-done', (_event, payload) => handler(payload)),
});
