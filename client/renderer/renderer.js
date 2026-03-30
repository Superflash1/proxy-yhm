const urlInput = document.getElementById('urlInput');
const backBtn = document.getElementById('backBtn');
const forwardBtn = document.getElementById('forwardBtn');
const reloadBtn = document.getElementById('reloadBtn');
const goBtn = document.getElementById('goBtn');
const bookmarkBtn = document.getElementById('bookmarkBtn');
const bookmarkList = document.getElementById('bookmarkList');
const downloadList = document.getElementById('downloadList');
const connectionStatus = document.getElementById('connectionStatus');
const tabsContainer = document.getElementById('tabsContainer');
const newTabBtn = document.getElementById('newTabBtn');
const webviewContainer = document.getElementById('webviewContainer');
const settingsBtn = document.getElementById('settingsBtn');
const logsBtn = document.getElementById('logsBtn');
const settingsDialog = document.getElementById('settingsDialog');
const logsDialog = document.getElementById('logsDialog');
const settingsClose = document.getElementById('settingsClose');
const settingsCancel = document.getElementById('settingsCancel');
const settingsSave = document.getElementById('settingsSave');
const serverHostInput = document.getElementById('serverHostInput');
const serverPortInput = document.getElementById('serverPortInput');
const authTokenInput = document.getElementById('authTokenInput');
const configPathLabel = document.getElementById('configPathLabel');
const configSaveResult = document.getElementById('configSaveResult');
const logsClose = document.getElementById('logsClose');
const logsClear = document.getElementById('logsClear');
const logsList = document.getElementById('logsList');
const logFilter = document.getElementById('logFilter');
const tabs = [];
const logs = [];
let activeTabId = null;
let activeProfileId = 'default';

function normalizeUrl(input) {
  if (!input) return '';
  if (/^https?:\/\//i.test(input)) return input;
  return `https://${input}`;
}

function getActiveTab() {
  return tabs.find((x) => x.id === activeTabId) || null;
}

function getActiveWebview() {
  const tab = getActiveTab();
  return tab ? tab.webview : null;
}

function appendDownload(text) {
  const li = document.createElement('li');
  li.textContent = text;
  downloadList.prepend(li);
}

function renderBookmarkItem(item) {
  const li = document.createElement('li');
  const title = document.createElement('div');
  title.textContent = item.title;
  title.style.fontWeight = '600';

  const url = document.createElement('div');
  url.textContent = item.url;
  url.style.fontSize = '12px';
  url.style.wordBreak = 'break-all';

  const actions = document.createElement('div');
  actions.style.marginTop = '6px';
  actions.style.display = 'flex';
  actions.style.gap = '6px';

  const openBtn = document.createElement('button');
  openBtn.textContent = '打开';
  openBtn.onclick = () => navigate(item.url, true);

  const delBtn = document.createElement('button');
  delBtn.textContent = '删除';
  delBtn.onclick = async () => {
    await window.desktopAPI.deleteBookmark({ id: item.id });
    await refreshBookmarks();
  };

  actions.append(openBtn, delBtn);
  li.append(title, url, actions);
  return li;
}

async function refreshBookmarks() {
  const bookmarks = await window.desktopAPI.getBookmarks();
  bookmarkList.innerHTML = '';
  bookmarks.forEach((item) => bookmarkList.appendChild(renderBookmarkItem(item)));
}

function renderTabs() {
  tabsContainer.innerHTML = '';

  tabs.forEach((tab) => {
    const tabEl = document.createElement('div');
    tabEl.className = `tab-item ${tab.id === activeTabId ? 'active' : ''}`;

    const titleEl = document.createElement('div');
    titleEl.className = 'tab-title';
    titleEl.textContent = tab.title || '新标签页';
    titleEl.onclick = () => switchTab(tab.id);

    const closeEl = document.createElement('button');
    closeEl.className = 'tab-close';
    closeEl.textContent = '×';
    closeEl.onclick = (e) => {
      e.stopPropagation();
      closeTab(tab.id);
    };

    tabEl.append(titleEl, closeEl);
    tabsContainer.appendChild(tabEl);

    tab.webview.classList.toggle('active', tab.id === activeTabId);
  });

  const active = getActiveTab();
  if (active) {
    urlInput.value = active.webview.getURL() || active.url || '';
  }
}

function bindWebviewEvents(tab) {
  tab.webview.addEventListener('did-navigate', () => {
    tab.url = tab.webview.getURL();
    if (tab.id === activeTabId) {
      urlInput.value = tab.url;
    }
  });

  tab.webview.addEventListener('page-title-updated', () => {
    tab.title = tab.webview.getTitle() || tab.url || '新标签页';
    renderTabs();
  });

  tab.webview.addEventListener('did-fail-load', (event) => {
    if (event.errorCode === -3) return;
    appendDownload(`页面加载失败: ${event.errorDescription} (${event.errorCode})`);
    addLog({
      level: 'error',
      type: 'webview',
      message: `页面加载失败: ${event.errorDescription} (${event.errorCode})`,
      time: new Date().toISOString(),
      details: {
        url: event.validatedURL,
        errorCode: event.errorCode,
        description: event.errorDescription,
      },
    });
  });

  tab.webview.addEventListener('did-finish-load', () => {
    addLog({
      level: 'info',
      type: 'webview',
      message: `页面加载完成 ${tab.webview.getURL()}`,
      time: new Date().toISOString(),
      details: { url: tab.webview.getURL() },
    });
  });

  tab.webview.addEventListener('console-message', (event) => {
    addLog({
      level: event.level === 3 ? 'error' : 'info',
      type: 'console',
      message: event.message,
      time: new Date().toISOString(),
      details: {
        url: tab.webview.getURL(),
        line: event.line,
        sourceId: event.sourceId,
      },
    });
  });
}

function createTab(initialUrl = 'https://ipinfo.io/ip') {
  const id = `tab-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const webview = document.createElement('webview');
  webview.className = 'webview-item';
  webview.setAttribute('partition', `persist:${activeProfileId}`);
  webview.setAttribute('allowpopups', '');

  const tab = {
    id,
    title: '新标签页',
    url: initialUrl,
    webview,
  };

  webviewContainer.appendChild(webview);
  tabs.push(tab);
  bindWebviewEvents(tab);
  switchTab(id);
  webview.src = normalizeUrl(initialUrl);
}

function switchTab(tabId) {
  activeTabId = tabId;
  renderTabs();
}

function closeTab(tabId) {
  if (tabs.length === 1) return;
  const index = tabs.findIndex((x) => x.id === tabId);
  if (index < 0) return;

  const [removed] = tabs.splice(index, 1);
  removed.webview.remove();

  if (activeTabId === tabId) {
    const fallback = tabs[index] || tabs[index - 1] || tabs[0];
    activeTabId = fallback.id;
  }

  renderTabs();
}

function navigate(raw, forceNewTab = false) {
  const target = normalizeUrl(raw);
  if (!target) return;

  if (forceNewTab) {
    createTab(target);
    return;
  }

  const webview = getActiveWebview();
  if (!webview) return;

  urlInput.value = target;
  webview.src = target;
}

function formatLogItem(item) {
  const container = document.createElement('div');
  container.className = `log-item log-${item.level || 'info'}`;

  const meta = document.createElement('div');
  meta.className = 'log-meta';
  meta.textContent = `[${new Date(item.time).toLocaleTimeString()}] ${item.type}`;

  const message = document.createElement('div');
  message.className = 'log-message';
  message.textContent = item.message;

  container.append(meta, message);

  if (item.details) {
    const details = document.createElement('pre');
    details.className = 'log-details';
    details.textContent = JSON.stringify(item.details, null, 2);
    container.appendChild(details);
  }

  return container;
}

function renderLogs() {
  const filter = logFilter.value;
  logsList.innerHTML = '';
  logs
    .filter((item) => filter === 'all' || item.type === filter)
    .slice()
    .reverse()
    .forEach((item) => logsList.appendChild(formatLogItem(item)));
}

function addLog(item) {
  logs.push(item);
  if (logs.length > 500) logs.shift();
  renderLogs();
}

async function openSettings() {
  const config = await window.desktopAPI.getConfig();
  serverHostInput.value = config.serverHost || '';
  serverPortInput.value = config.serverPort || '';
  authTokenInput.value = config.authToken || '';
  configPathLabel.textContent = config.configFilePath
    ? `配置文件: ${config.configFilePath}`
    : '配置文件: 未知';
  configSaveResult.textContent = '';
  settingsDialog.showModal();
}

async function openLogs() {
  const serverLogs = await window.desktopAPI.getLogs();
  logs.length = 0;
  serverLogs.forEach((item) => logs.push(item));
  renderLogs();
  logsDialog.showModal();
}

goBtn.addEventListener('click', () => navigate(urlInput.value));
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') navigate(urlInput.value);
});

backBtn.addEventListener('click', () => {
  const webview = getActiveWebview();
  if (webview && webview.canGoBack()) webview.goBack();
});

forwardBtn.addEventListener('click', () => {
  const webview = getActiveWebview();
  if (webview && webview.canGoForward()) webview.goForward();
});

reloadBtn.addEventListener('click', () => {
  const webview = getActiveWebview();
  if (webview) webview.reload();
});

newTabBtn.addEventListener('click', () => createTab('https://ipinfo.io/ip'));

bookmarkBtn.addEventListener('click', async () => {
  const webview = getActiveWebview();
  if (!webview) return;
  const currentUrl = webview.getURL();
  if (!currentUrl) return;

  await window.desktopAPI.addBookmark({
    bookmark: {
      title: webview.getTitle() || currentUrl,
      url: currentUrl,
    },
  });
  await refreshBookmarks();
});

settingsBtn.addEventListener('click', openSettings);
settingsClose.addEventListener('click', () => settingsDialog.close());
settingsCancel.addEventListener('click', () => settingsDialog.close());
settingsSave.addEventListener('click', async () => {
  const payload = {
    serverHost: serverHostInput.value.trim(),
    serverPort: Number(serverPortInput.value),
    authToken: authTokenInput.value.trim(),
  };

  const result = await window.desktopAPI.setConfig(payload);
  if (result.ok) {
    configSaveResult.textContent = result.persisted
      ? '已保存并应用（需刷新网页生效）'
      : '已应用（未能写入配置文件）';
  } else {
    configSaveResult.textContent = result.message || '保存失败';
  }

  addLog({
    level: result.ok ? 'info' : 'error',
    type: 'config',
    message: result.ok ? '配置已更新' : `配置更新失败: ${result.message || ''}`,
    time: new Date().toISOString(),
    details: payload,
  });
});

logsBtn.addEventListener('click', openLogs);
logsClose.addEventListener('click', () => logsDialog.close());
logsClear.addEventListener('click', async () => {
  await window.desktopAPI.clearLogs();
  logs.length = 0;
  renderLogs();
});

window.desktopAPI.onNavigate((payload) => {
  if (typeof payload === 'string') {
    navigate(payload);
    return;
  }
  navigate(payload?.url, Boolean(payload?.newTab));
});
window.desktopAPI.onOpenUrl((url) => navigate(url, true));
window.desktopAPI.onConnectionStatus((status) => {
  const ok = Boolean(status?.ok);
  connectionStatus.textContent = ok ? '已连接服务器' : '服务器未连接';
  connectionStatus.style.background = ok ? '#dcfce7' : '#fee2e2';
  connectionStatus.style.color = ok ? '#166534' : '#991b1b';
});
window.desktopAPI.onDownloadStarted((payload) => {
  appendDownload(`开始下载: ${payload.fileName}`);
  addLog({
    level: 'info',
    type: 'download',
    message: `开始下载: ${payload.fileName}`,
    time: new Date().toISOString(),
    details: payload,
  });
});
window.desktopAPI.onDownloadProgress((payload) => {
  if (payload.totalBytes > 0) {
    const progress = Math.floor((payload.receivedBytes / payload.totalBytes) * 100);
    appendDownload(`下载中: ${payload.fileName} ${progress}%`);
  }
});
window.desktopAPI.onDownloadDone((payload) => {
  appendDownload(`下载完成: ${payload.fileName} (${payload.state})`);
  addLog({
    level: payload.state === 'completed' ? 'info' : 'warn',
    type: 'download',
    message: `下载完成: ${payload.fileName} (${payload.state})`,
    time: new Date().toISOString(),
    details: payload,
  });
});

window.desktopAPI.onAppLog((payload) => {
  addLog(payload);
});

(async () => {
  const config = await window.desktopAPI.getConfig();
  activeProfileId = config.profileId || 'default';
  await refreshBookmarks();
  createTab('https://ipinfo.io/ip');
})();
