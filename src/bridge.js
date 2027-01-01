(function () {
  var mark = "__tw_bridge_" + Math.random().toString(36).slice(2, 10);
  try {
    Object.defineProperty(window, mark, { value: 1, enumerable: false, configurable: false });
  } catch (e) { return; }

  var sourceSent = false;

  function post(data) {
    try {
      window.postMessage(data, location.origin);
    } catch (e) {
      try { window.postMessage(data, "*"); } catch (err) {}
    }
  }

  async function pushConfig() {
    try {
      var cfg = await chrome.runtime.sendMessage({ type: "GET_TAB_CONFIG" });
      if (!cfg) return;
      post({ channel: "dom-sync", action: "cfg", payload: cfg });
      if (cfg.workerEnabled !== false && !sourceSent) {
        sourceSent = true;
        fetch(chrome.runtime.getURL("clock-engine.js"))
          .then(function (response) { return response.text(); })
          .then(function (source) { post({ channel: "dom-sync", action: "src", payload: source }); })
          .catch(function () {});
      }
    } catch (e) {}
  }

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.channel === "dom-sync" && data.action === "hi") pushConfig();
  }, false);

  chrome.runtime.onMessage.addListener(function (message) {
    if (message && message.type === "TW_CONFIG_CHANGED") pushConfig();
  });

  chrome.storage.onChanged.addListener(function () {
    pushConfig();
  });

  pushConfig();
})();
