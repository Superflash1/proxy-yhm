const { app, BrowserWindow, ipcMain, session, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const Store = require('electron-store');

function getConfigCandidatePaths() {
  return [
    path.join(path.dirname(process.execPath), 'app.config.json'),
    path.join(process.resourcesPath || '', 'app.config.json'),
    path.join(__dirname, 'app.config.json'),
  ];
}

function normalizeConfig(raw) {
  const defaults = {
    serverHost: '127.0.0.1',
    serverPort: 8080,
    authToken: 'change-me',
  };

  return {
    serverHost: String(raw?.serverHost || defaults.serverHost).trim(),
    serverPort: Number(raw?.serverPort || defaults.serverPort),
    authToken: String(raw?.authToken || defaults.authToken).trim(),
  };
}

function loadRuntimeConfig() {
  const candidatePaths = getConfigCandidatePaths();

  for (const configPath of candidatePaths) {
    try {
      if (!configPath || !fs.existsSync(configPath)) continue;
      const raw = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        config: normalizeConfig(parsed),
        path: configPath,
      };
    } catch {
      // try next path
    }
  }

  return {
    config: normalizeConfig(null),
    path: candidatePaths[0],
  };
}

const loaded = loadRuntimeConfig();
let configFilePath = loaded.path;

let SERVER_HOST = process.env.SERVER_HOST || loaded.config.serverHost;
let SERVER_PORT = Number(process.env.SERVER_PORT || loaded.config.serverPort);
let AUTH_TOKEN = process.env.AUTH_TOKEN || loaded.config.authToken;

const store = new Store({
  defaults: {
    profileId: 'default',
    bookmarks: [],
  },
});

let mainWindow;
let healthTimer = null;
const sessionInitFlags = new Set();
const appLogs = [];

function pushLog(level, type, message, details = null) {
  const record = {
    id: `${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    time: new Date().toISOString(),
    level,
    type,
    message,
    details,
  };

  appLogs.push(record);
  if (appLogs.length > 500) appLogs.shift();

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app-log', record);
  }
}

function persistRuntimeConfig(config) {
  const payload = JSON.stringify(config, null, 2);
  const candidatePaths = getConfigCandidatePaths();
  const writable = [];

  if (configFilePath) writable.push(configFilePath);
  candidatePaths.forEach((p) => {
    if (p && !writable.includes(p)) writable.push(p);
  });

  for (const targetPath of writable) {
    try {
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) continue;
      fs.writeFileSync(targetPath, payload, 'utf-8');
      configFilePath = targetPath;
      pushLog('info', 'config', '配置已保存', { path: targetPath, ...config });
      return { ok: true, path: targetPath };
    } catch {
      // try next
    }
  }

  return { ok: false, path: null };
}

function buildProxyRules() {
  return `http://${SERVER_HOST}:${SERVER_PORT}`;
}

function setupSessionNetworkLogs(targetSession, sessionName) {
  const flag = `${sessionName}-network-logs`;
  if (sessionInitFlags.has(flag)) return;
  sessionInitFlags.add(flag);

  targetSession.webRequest.onCompleted((details) => {
    if (!/^https?:/i.test(details.url || '')) return;
    pushLog('info', 'proxy', `请求完成 ${details.statusCode} ${details.method} ${details.url}`, {
      session: sessionName,
      statusCode: details.statusCode,
      method: details.method,
      url: details.url,
      fromCache: details.fromCache,
      ip: details.ip,
    });
  });

  targetSession.webRequest.onErrorOccurred((details) => {
    if (!/^https?:/i.test(details.url || '')) return;
    pushLog('error', 'proxy', `请求失败 ${details.error} ${details.method} ${details.url}`, {
      session: sessionName,
      error: details.error,
      method: details.method,
      url: details.url,
    });
  });
}

async function configureSession(targetSession, sessionName) {
  await targetSession.setProxy({
    proxyRules: buildProxyRules(),
    proxyBypassRules: '<-loopback>', // Force loopback to also go through proxy if needed, or leave empty. But usually empty works. Let's use `<-loopback>` to force localhost through proxy just in case.
  });

  const flag = `${sessionName}-headers`;
  if (!sessionInitFlags.has(flag)) {
    targetSession.webRequest.onBeforeSendHeaders((details, callback) => {
      // 普通 HTTP 请求的认证头
      details.requestHeaders['X-Auth-Token'] = AUTH_TOKEN;
      // 移除手动的 Proxy-Authorization 注入，这会干扰 Chromium 处理 CONNECT 请求

      callback({ requestHeaders: details.requestHeaders });
    });
    sessionInitFlags.add(flag);
  }

  setupSessionNetworkLogs(targetSession, sessionName);
}

async function applyRuntimeConfig(rawConfig) {
  const next = normalizeConfig(rawConfig);

  if (!next.serverHost || !next.serverPort || !next.authToken) {
    return { ok: false, message: '配置无效，请检查 IP/端口/密码' };
  }

  SERVER_HOST = next.serverHost;
  SERVER_PORT = Number(next.serverPort);
  AUTH_TOKEN = next.authToken;

  await configureSession(session.defaultSession, 'default');
  const profileSession = session.fromPartition(`persist:${getActiveProfileId()}`);
  await configureSession(profileSession, `persist:${getActiveProfileId()}`);

  const persist = persistRuntimeConfig(next);
  pushLog('info', 'config', '已应用新配置', {
    serverHost: SERVER_HOST,
    serverPort: SERVER_PORT,
    configFilePath: configFilePath || null,
  });

  return {
    ok: true,
    persisted: persist.ok,
    configFilePath: configFilePath || null,
  };
}

function parseProfileIdFromArgs(argv) {
  const profileArg = argv.find((arg) => arg.startsWith('--profile='));
  if (!profileArg) return null;
  const value = profileArg.slice('--profile='.length).trim();
  return value || null;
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
        const ok = res.statusCode === 200;
        pushLog(ok ? 'info' : 'warn', 'health', `健康检查: ${res.statusCode}`, {
          host: SERVER_HOST,
          port: SERVER_PORT,
          statusCode: res.statusCode || 0,
        });
        resolve({ ok, statusCode: res.statusCode || 0 });
        res.resume();
      }
    );

    req.on('error', (err) => {
      pushLog('error', 'health', '健康检查失败', {
        host: SERVER_HOST,
        port: SERVER_PORT,
        error: err?.message || 'unknown',
      });
      resolve({ ok: false, statusCode: 0 });
    });

    req.on('timeout', () => {
      req.destroy();
      pushLog('warn', 'health', '健康检查超时', {
        host: SERVER_HOST,
        port: SERVER_PORT,
      });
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
      webviewTag: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('navigate', { url, newTab: true });
    }
    return { action: 'deny' };
  });
}

app.whenReady().then(async () => {
  const cliProfileId = parseProfileIdFromArgs(process.argv);
  if (cliProfileId) {
    store.set('profileId', cliProfileId);
  }

  await configureSession(session.defaultSession, 'default');

  const profileName = `persist:${getActiveProfileId()}`;
  const profileSession = session.fromPartition(profileName);
  await configureSession(profileSession, profileName);

  session.defaultSession.on('will-download', async (_event, item) => {
    const result = await dialog.showSaveDialog({
      defaultPath: item.getFilename(),
    });

    if (result.canceled || !result.filePath) {
      item.cancel();
      return;
    }

    item.setSavePath(result.filePath);
    pushLog('info', 'download', `开始下载: ${item.getFilename()}`, {
      savePath: result.filePath,
    });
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
      pushLog(state === 'completed' ? 'info' : 'warn', 'download', `下载结束: ${item.getFilename()} (${state})`);
      mainWindow.webContents.send('download-done', {
        fileName: item.getFilename(),
        state,
      });
    });
  });

  createWindow();

  pushLog('info', 'config', '当前运行配置', {
    serverHost: SERVER_HOST,
    serverPort: SERVER_PORT,
    configFilePath,
  });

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

  app.on('login', (event, webContents, request, authInfo, callback) => {
    if (authInfo.isProxy) {
      event.preventDefault();
      callback('token', AUTH_TOKEN);
    }
  });
});

ipcMain.handle('config:get', () => ({
  serverHost: SERVER_HOST,
  serverPort: SERVER_PORT,
  authToken: AUTH_TOKEN,
  profileId: getActiveProfileId(),
  configFilePath,
}));

ipcMain.handle('config:set', async (_event, payload) => {
  return applyRuntimeConfig(payload || {});
});

ipcMain.handle('logs:get', () => appLogs);
ipcMain.handle('logs:clear', () => {
  appLogs.length = 0;
  return { ok: true };
});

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
