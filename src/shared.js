(function (root) {
  const RATES = [0.1, 0.25, 0.5, 1, 2, 4, 8, 16];
  const MIN_RATE = 0.1;
  const MAX_RATE = 16;

  const DEFAULT_SETTINGS = {
    globalRate: 1,
    ruleMode: "all",
    sites: [],
    animationsEnabled: true,
    mediaEnabled: true,
    workerEnabled: true,
    cdpEnabled: false
  };

  function clampRate(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.min(MAX_RATE, Math.max(MIN_RATE, n));
  }

  function normalizeHost(input) {
    let s = String(input || "").trim().toLowerCase();
    s = s.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "");
    s = s.replace(/^\*\./, "").replace(/^\.+|\.+$/g, "");
    return s;
  }

  function hostMatches(ruleHost, hostname) {
    const rule = String(ruleHost || "").toLowerCase();
    const host = String(hostname || "").toLowerCase();
    if (!rule || !host) return false;
    if (rule.startsWith("*.")) {
      const base = rule.slice(2);
      return host === base || host.endsWith("." + base);
    }
    return host === rule;
  }

  function findSite(sites, hostname) {
    const list = Array.isArray(sites) ? sites : [];
    return list.find((item) => hostMatches(item.host, hostname)) || null;
  }

  function hostnameOf(url) {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch (e) {
      return "";
    }
  }

  function formatRate(rate) {
    const n = Number(rate);
    if (!Number.isFinite(n)) return "1x";
    return (Math.round(n * 100) / 100) + "x";
  }

  root.TW = {
    RATES: RATES,
    MIN_RATE: MIN_RATE,
    MAX_RATE: MAX_RATE,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    clampRate: clampRate,
    normalizeHost: normalizeHost,
    hostMatches: hostMatches,
    findSite: findSite,
    hostnameOf: hostnameOf,
    formatRate: formatRate
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
