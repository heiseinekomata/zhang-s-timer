(function () {
  var $ = function (id) { return document.getElementById(id); };
  var state = null;
  var tabId = null;

  function render() {
    if (!state) return;
    var cfg = state.config;
    var settings = state.settings;
    var tabState = state.tabState;

    $("host").textContent = cfg && cfg.hostname ? cfg.hostname : "本页无法调节火候";
    $("rate").textContent = cfg && cfg.active ? TW.formatRate(cfg.rate) : "未生效";
    $("rate").className = "rate" + (cfg && cfg.active ? "" : " off");

    var modeEl = $("mode");
    if (cfg && cfg.active && cfg.mode === "cdp") {
      modeEl.textContent = "CDP 实验";
    } else if (cfg && cfg.active) {
      modeEl.textContent = "注入式";
    } else {
      modeEl.textContent = "未生效";
    }
    modeEl.className = "badge" + (cfg && cfg.active ? "" : " off");

    $("tabEnabled").checked = tabState.enabled !== false;
    $("animationsEnabled").checked = settings.animationsEnabled !== false;
    $("mediaEnabled").checked = settings.mediaEnabled !== false;
    $("workerEnabled").checked = settings.workerEnabled !== false;
    $("cdpEnabled").checked = settings.cdpEnabled !== false && !!tabState.cdp;
    $("cdpWarn").style.display = $("cdpEnabled").checked ? "block" : "none";

    var activeRate = cfg && cfg.active ? cfg.rate : null;
    var buttons = $("rateGrid").querySelectorAll(".rate-btn");
    buttons.forEach(function (btn) {
      btn.classList.toggle("active", activeRate != null && Number(btn.dataset.rate) === Number(activeRate));
    });
  }

  function buildRateGrid() {
    var grid = $("rateGrid");
    TW.RATES.forEach(function (r) {
      var btn = document.createElement("button");
      btn.className = "rate-btn";
      btn.dataset.rate = String(r);
      btn.textContent = TW.formatRate(r);
      btn.addEventListener("click", async function () {
        if (tabId == null) return;
        if (state && state.tabState.enabled === false) {
          await chrome.runtime.sendMessage({ type: "SET_TAB_ENABLED", tabId: tabId, enabled: true });
        }
        await chrome.runtime.sendMessage({ type: "SET_TAB_RATE", tabId: tabId, rate: r });
        await refresh();
      });
      grid.appendChild(btn);
    });
  }

  function send(type, payload) {
    return chrome.runtime.sendMessage(Object.assign({ type: type }, payload || {}));
  }

  async function refresh() {
    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs.length) return;
    tabId = tabs[0].id;
    state = await send("GET_POPUP_STATE", { tabId: tabId });
    render();
  }

  $("tabEnabled").addEventListener("change", async function (e) {
    if (tabId == null) return;
    await send("SET_TAB_ENABLED", { tabId: tabId, enabled: e.target.checked });
    await refresh();
  });

  $("animationsEnabled").addEventListener("change", async function (e) {
    await chrome.storage.local.set({ animationsEnabled: e.target.checked });
    await refresh();
  });

  $("mediaEnabled").addEventListener("change", async function (e) {
    await chrome.storage.local.set({ mediaEnabled: e.target.checked });
    await refresh();
  });

  $("workerEnabled").addEventListener("change", async function (e) {
    await chrome.storage.local.set({ workerEnabled: e.target.checked });
    await refresh();
  });

  $("cdpEnabled").addEventListener("change", async function (e) {
    if (tabId == null) return;
    await send("SET_CDP", { tabId: tabId, enabled: e.target.checked });
    await refresh();
  });

  $("resetTab").addEventListener("click", async function () {
    if (tabId == null) return;
    await send("RESET_TAB", { tabId: tabId });
    await refresh();
  });

  $("openOptions").addEventListener("click", function () {
    chrome.runtime.openOptionsPage();
  });

  buildRateGrid();
  refresh();
})();
