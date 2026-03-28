const { app, BrowserWindow, ipcMain, session, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const Store = require('electron-store');

function loadRuntimeConfig() {
  const configPath = path.join(__dirname, 'app.config.json');
  const defaults = {
    serverHost: '127.0.0.1',
    serverPort: 8080,
    authToken: 'change-me',
  };

  try {
    if (!fs.existsSync(configPath)) return defaults;
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      serverHost: parsed.serverHost || defaults.serverHost,
      serverPort: Number(parsed.serverPort || defaults.serverPort),
      authToken: parsed.authToken || defaults.authToken,
    };
  } catch {
    return defaults;
  }
}

const runtimeConfig = loadRuntimeConfig();
const SERVER_HOST = process.env.SERVER_HOST || runtimeConfig.serverHost;
const SERVER_PORT = Number(process.env.SERVER_PORT || runtimeConfig.serverPort);
const AUTH_TOKEN = process.env.AUTH_TOKEN || runtimeConfig.authToken;

const store = new Store({
  defaults: {
    profileId: 'default',
    bookmarks: [],
  },
});

let mainWindow;
let healthTimer = null;

function parseProfileIdFromArgs(argv) {
  const profileArg = argv.find((arg) => arg.startsWith('--profile='));
  if (!profileArg) return null;
  const value = profileArg.slice('--profile='.length).trim();
  return value || null;
}

function buildProxyRules() {
  return `http=${SERVER_HOST}:${SERVER_PORT};https=${SERVER_HOST}:${SERVER_PORT}`;
}

function checkServerHealth() {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: SERVER_HOST,
        port: SERVER_PORT,
        path: '/health',
        headers: {
          'X-Auth-Token': AUTH_TOKEN,
        },
        timeout: 3000,
      },
      (res) => {
        resolve({ ok: res.statusCode === 200, statusCode: res.statusCode || 0 });
        res.resume();
      }
    );

    req.on('error', () => resolve({ ok: false, statusCode: 0 }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, statusCode: 0 });
    });
  });
}

function getActiveProfileId() {
  return String(store.get('profileId') || 'default').trim() || 'default';
}

function getBookmarks() {
  const list = store.get('bookmarks');
  return Array.isArray(list) ? list : [];
}

function setBookmarks(items) {
  store.set('bookmarks', Array.isArray(items) ? items : []);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(async () => {
  const cliProfileId = parseProfileIdFromArgs(process.argv);
  if (cliProfileId) {
    store.set('profileId', cliProfileId);
  }

  await session.defaultSession.setProxy({
    proxyRules: buildProxyRules(),
    proxyBypassRules: '<-loopback>',
  });

  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    details.requestHeaders['X-Auth-Token'] = AUTH_TOKEN;
    callback({ requestHeaders: details.requestHeaders });
  });

  session.defaultSession.on('will-download', async (_event, item) => {
    const result = await dialog.showSaveDialog({
      defaultPath: item.getFilename(),
    });

    if (result.canceled || !result.filePath) {
      item.cancel();
      return;
    }

    item.setSavePath(result.filePath);
    mainWindow.webContents.send('download-started', {
      fileName: item.getFilename(),
      savePath: result.filePath,
    });

    item.on('updated', () => {
      mainWindow.webContents.send('download-progress', {
        fileName: item.getFilename(),
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
      });
    });

    item.once('done', (_e, state) => {
      mainWindow.webContents.send('download-done', {
        fileName: item.getFilename(),
        state,
      });
    });
  });

  createWindow();

  const initialStatus = await checkServerHealth();
  mainWindow.webContents.once('did-finish-load', () => {
    mainWindow.webContents.send('connection-status', initialStatus);
  });

  healthTimer = setInterval(async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const status = await checkServerHealth();
    mainWindow.webContents.send('connection-status', status);
  }, 5000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

ipcMain.handle('config:get', () => ({
  serverHost: SERVER_HOST,
  serverPort: SERVER_PORT,
  profileId: getActiveProfileId(),
}));

ipcMain.handle('bookmarks:get', () => getBookmarks());
ipcMain.handle('bookmarks:add', (_event, payload) => {
  const bookmark = payload?.bookmark;
  if (!bookmark?.url) return null;

  const items = getBookmarks();
  const record = {
    id: Date.now().toString(),
    title: bookmark.title || bookmark.url,
    url: bookmark.url,
    createdAt: new Date().toISOString(),
  };
  items.push(record);
  setBookmarks(items);
  return record;
});

ipcMain.handle('bookmarks:delete', (_event, payload) => {
  const id = payload?.id;
  const items = getBookmarks().filter((x) => x.id !== id);
  setBookmarks(items);
  return { ok: true };
});

ipcMain.handle('browser:navigate', (_event, url) => {
  mainWindow.webContents.send('navigate', url);
  return { ok: true };
});

app.on('window-all-closed', () => {
  if (healthTimer) {
    clearInterval(healthTimer);
    healthTimer = null;
  }

  if (process.platform !== 'darwin') app.quit();
});
