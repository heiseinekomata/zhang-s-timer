(function () {
  var $ = function (id) { return document.getElementById(id); };
  var settings = null;

  function rateOptions(selected) {
    return TW.RATES.map(function (r) {
      return '<option value="' + r + '"' + (Number(r) === Number(selected) ? " selected" : "") + '>' + TW.formatRate(r) + "</option>";
    }).join("");
  }

  function buildGlobalGrid() {
    var grid = $("globalRateGrid");
    TW.RATES.forEach(function (r) {
      var btn = document.createElement("button");
      btn.className = "rate-btn";
      btn.dataset.rate = String(r);
      btn.textContent = TW.formatRate(r);
      btn.addEventListener("click", async function () {
        settings.globalRate = r;
        await chrome.storage.local.set({ globalRate: r });
        render();
      });
      grid.appendChild(btn);
    });
  }

  function render() {
    var grid = $("globalRateGrid").querySelectorAll(".rate-btn");
    grid.forEach(function (btn) {
      btn.classList.toggle("active", Number(btn.dataset.rate) === Number(settings.globalRate));
    });

    var radios = document.querySelectorAll('input[name="ruleMode"]');
    radios.forEach(function (radio) {
      radio.checked = radio.value === settings.ruleMode;
    });

    $("animationsEnabled").checked = settings.animationsEnabled !== false;
    $("mediaEnabled").checked = settings.mediaEnabled !== false;
    $("workerEnabled").checked = settings.workerEnabled !== false;
    $("cdpEnabled").checked = settings.cdpEnabled !== false;
    $("newRate").innerHTML = rateOptions(settings.globalRate);

    var list = $("siteList");
    list.innerHTML = "";
    var sites = Array.isArray(settings.sites) ? settings.sites : [];
    $("emptySites").style.display = sites.length ? "none" : "block";

    sites.forEach(function (site, index) {
      var li = document.createElement("li");
      li.className = "site-item";
      li.innerHTML =
        '<span class="host"></span>' +
        '<span class="actions">' +
        '<select class="site-rate">' + rateOptions(site.rate == null ? settings.globalRate : site.rate) + "</select>" +
        '<button class="del-btn">删除</button>' +
        "</span>";
      li.querySelector(".host").textContent = site.host;
      li.querySelector(".site-rate").addEventListener("change", async function (e) {
        settings.sites[index].rate = Number(e.target.value);
        await chrome.storage.local.set({ sites: settings.sites });
      });
      li.querySelector(".del-btn").addEventListener("click", async function () {
        settings.sites.splice(index, 1);
        await chrome.storage.local.set({ sites: settings.sites });
        render();
      });
      list.appendChild(li);
    });
  }

  document.querySelectorAll('input[name="ruleMode"]').forEach(function (radio) {
    radio.addEventListener("change", async function (e) {
      settings.ruleMode = e.target.value;
      await chrome.storage.local.set({ ruleMode: settings.ruleMode });
    });
  });

  ["animationsEnabled", "mediaEnabled", "workerEnabled", "cdpEnabled"].forEach(function (key) {
    $(key).addEventListener("change", async function (e) {
      settings[key] = e.target.checked;
      var patch = {};
      patch[key] = e.target.checked;
      await chrome.storage.local.set(patch);
    });
  });

  $("addSite").addEventListener("click", async function () {
    var host = TW.normalizeHost($("newHost").value);
    if (!host) return;
    var rate = Number($("newRate").value);
    var existing = settings.sites.find(function (s) {
      return s.host.toLowerCase() === host.toLowerCase();
    });
    if (existing) existing.rate = rate;
    else settings.sites.push({ host: host, rate: rate });
    await chrome.storage.local.set({ sites: settings.sites });
    $("newHost").value = "";
    render();
  });

  $("newHost").addEventListener("keydown", function (e) {
    if (e.key === "Enter") $("addSite").click();
  });

  (async function init() {
    var stored = await chrome.storage.local.get(null);
    settings = Object.assign({}, TW.DEFAULT_SETTINGS, stored);
    if (!Array.isArray(settings.sites)) settings.sites = [];
    buildGlobalGrid();
    render();
  })();
})();
