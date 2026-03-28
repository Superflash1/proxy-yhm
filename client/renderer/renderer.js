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
const tabs = [];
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



window.desktopAPI.onNavigate((url) => navigate(url));
window.desktopAPI.onConnectionStatus((status) => {
  const ok = Boolean(status?.ok);
  connectionStatus.textContent = ok ? '已连接服务器' : '服务器未连接';
  connectionStatus.style.background = ok ? '#dcfce7' : '#fee2e2';
  connectionStatus.style.color = ok ? '#166534' : '#991b1b';
});
window.desktopAPI.onDownloadStarted((payload) => {
  appendDownload(`开始下载: ${payload.fileName}`);
});
window.desktopAPI.onDownloadProgress((payload) => {
  if (payload.totalBytes > 0) {
    const progress = Math.floor((payload.receivedBytes / payload.totalBytes) * 100);
    appendDownload(`下载中: ${payload.fileName} ${progress}%`);
  }
});
window.desktopAPI.onDownloadDone((payload) => {
  appendDownload(`下载完成: ${payload.fileName} (${payload.state})`);
});

(async () => {
  const config = await window.desktopAPI.getConfig();
  activeProfileId = config.profileId || 'default';
  await refreshBookmarks();
  createTab('https://ipinfo.io/ip');
})();
