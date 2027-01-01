importScripts("shared.js");

const { DEFAULT_SETTINGS, clampRate, findSite, hostnameOf } = TW;
const CDP_TICK_MS = 80;
const cdpSessions = new Map();

async function getSettings() {
  const stored = await chrome.storage.local.get(null);
  return Object.assign({}, DEFAULT_SETTINGS, stored);
}

async function getSessionTabs() {
  const stored = await chrome.storage.session.get("tabs");
  return stored.tabs || {};
}

async function setSessionTabs(tabs) {
  await chrome.storage.session.set({ tabs: tabs });
}

async function getTabState(tabId) {
  const tabs = await getSessionTabs();
  const key = String(tabId);
  return Object.assign({ enabled: true, rate: null, cdp: false }, tabs[key] || {});
}

async function setTabState(tabId, patch) {
  const tabs = await getSessionTabs();
  const key = String(tabId);
  tabs[key] = Object.assign({ enabled: true, rate: null, cdp: false }, tabs[key] || {}, patch);
  await setSessionTabs(tabs);
  return tabs[key];
}

async function effectiveConfig(tabId, url) {
  const settings = await getSettings();
  const tabState = await getTabState(tabId);
  const hostname = hostnameOf(url || "");
  const site = findSite(settings.sites, hostname);

  let active = tabState.enabled !== false;
  if (active && settings.ruleMode === "whitelist" && !site) active = false;
  if (active && settings.ruleMode === "blacklist" && site) active = false;

  let rate = clampRate(site && site.rate != null ? site.rate : settings.globalRate);
  if (tabState.rate != null) rate = clampRate(tabState.rate);

  const cdpActive = active && settings.cdpEnabled && tabState.cdp === true;
  return {
    active: active,
    rate: rate,
    mode: cdpActive ? "cdp" : "inject",
    animationsEnabled: settings.animationsEnabled !== false,
    mediaEnabled: settings.mediaEnabled !== false,
    workerEnabled: settings.workerEnabled !== false,
    hostname: hostname
  };
}

async function broadcast(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "TW_CONFIG_CHANGED" });
  } catch (e) {
    // 标签页尚未就绪或为 chrome:// 页面，忽略
  }
}

async function syncCdpForTab(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) {
    await stopCdp(tabId);
    return;
  }
  const cfg = await effectiveConfig(tabId, tab.url);
  if (cfg.mode === "cdp") {
    await startCdp(tabId, cfg.rate);
  } else {
    await stopCdp(tabId);
  }
  await broadcast(tabId);
}

async function startCdp(tabId, rate) {
  const existing = cdpSessions.get(tabId);
  if (existing) {
    existing.rate = clampRate(rate);
    return true;
  }
  try {
    await chrome.debugger.attach({ tabId: tabId }, "1.3");
  } catch (e) {
    return false;
  }
  const state = { tabId: tabId, rate: clampRate(rate), last: Date.now(), timer: null };
  cdpSessions.set(tabId, state);
  try {
    await chrome.debugger.sendCommand({ tabId: tabId }, "Emulation.setVirtualTimePolicy", {
      policy: "advance",
      budget: 1,
      maxVirtualTimeTaskStarvationCount: 100
    });
  } catch (e) {
    await stopCdp(tabId);
    return false;
  }
  state.timer = setInterval(() => tickCdp(tabId), CDP_TICK_MS);
  return true;
}

function tickCdp(tabId) {
  const state = cdpSessions.get(tabId);
  if (!state) return;
  const now = Date.now();
  const delta = Math.min(500, Math.max(1, now - state.last));
  state.last = now;
  const budget = Math.max(1, Math.round(delta * state.rate));
  chrome.debugger.sendCommand({ tabId: tabId }, "Emulation.setVirtualTimePolicy", {
    policy: "advance",
    budget: budget,
    maxVirtualTimeTaskStarvationCount: 100
  }).catch(() => stopCdp(tabId));
}

async function stopCdp(tabId) {
  const state = cdpSessions.get(tabId);
  if (!state) return;
  cdpSessions.delete(tabId);
  if (state.timer) clearInterval(state.timer);
  try {
    await chrome.debugger.detach({ tabId: tabId });
  } catch (e) {
    // 已分离
  }
  await broadcast(tabId);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab && sender.tab.id;
  const url = sender.tab && sender.tab.url;

  (async () => {
    if (message && message.type === "GET_TAB_CONFIG") {
      if (tabId == null) {
        sendResponse(await getSettings());
      } else {
        sendResponse(await effectiveConfig(tabId, url));
      }
      return;
    }

    if (message && message.type === "GET_POPUP_STATE") {
      const targetTabId = message.tabId;
      const tab = await chrome.tabs.get(targetTabId).catch(() => null);
      const settings = await getSettings();
      const tabState = await getTabState(targetTabId);
      const cfg = tab ? await effectiveConfig(targetTabId, tab.url) : null;
      sendResponse({
        settings: settings,
        tabState: tabState,
        config: cfg,
        url: tab ? tab.url : "",
        cdpAttached: cdpSessions.has(targetTabId)
      });
      return;
    }

    if (message && message.type === "SET_TAB_RATE") {
      await setTabState(message.tabId, { rate: clampRate(message.rate) });
      await syncCdpForTab(message.tabId);
      sendResponse({ ok: true });
      return;
    }

    if (message && message.type === "SET_TAB_ENABLED") {
      await setTabState(message.tabId, { enabled: !!message.enabled });
      await syncCdpForTab(message.tabId);
      sendResponse({ ok: true });
      return;
    }

    if (message && message.type === "SET_CDP") {
      const want = !!message.enabled;
      const settings = await getSettings();
      if (want && !settings.cdpEnabled) {
        settings.cdpEnabled = true;
        await chrome.storage.local.set({ cdpEnabled: true });
      }
      await setTabState(message.tabId, { cdp: want });
      await syncCdpForTab(message.tabId);
      sendResponse({ ok: true, attached: cdpSessions.has(message.tabId) });
      return;
    }

    if (message && message.type === "RESET_TAB") {
      await setTabState(message.tabId, { enabled: true, rate: null, cdp: false });
      await syncCdpForTab(message.tabId);
      sendResponse({ ok: true });
      return;
    }

    sendResponse({ ok: false });
  })();

  return true;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" && areaName !== "session") return;
  (async () => {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id == null) continue;
      if (areaName === "local" && changes.cdpEnabled) {
        await syncCdpForTab(tab.id);
      } else {
        await broadcast(tab.id);
      }
    }
  })();
});

chrome.debugger.onDetach.addListener((source) => {
  const tabId = source.tabId;
  const state = cdpSessions.get(tabId);
  if (state && state.timer) clearInterval(state.timer);
  cdpSessions.delete(tabId);
  broadcast(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const state = cdpSessions.get(tabId);
  if (state && state.timer) clearInterval(state.timer);
  cdpSessions.delete(tabId);
  (async () => {
    const tabs = await getSessionTabs();
    if (tabs[String(tabId)]) {
      delete tabs[String(tabId)];
      await setSessionTabs(tabs);
    }
  })();
});
