(function () {
  var G = typeof self !== "undefined" ? self : (typeof window !== "undefined" ? window : globalThis);
  var IS_WINDOW = typeof window !== "undefined" && typeof document !== "undefined";

  var nativeToString = Function.prototype.toString;
  if (!/^\s*function toString\(\) \{ \[native code\] \}\s*$/.test(
    nativeToString.call(Function.prototype.toString)
  )) return;

  var wrappedFns = new WeakSet();
  var nativeCodeTexts = new WeakMap();

  function maskNative(fn, text, name, length) {
    wrappedFns.add(fn);
    nativeCodeTexts.set(fn, text);
    if (name != null) {
      try { Object.defineProperty(fn, "name", { value: name, configurable: true }); } catch (e) {}
    }
    if (length != null) {
      try { Object.defineProperty(fn, "length", { value: length, configurable: true }); } catch (e) {}
    }
    return fn;
  }

  Function.prototype.toString = maskNative(function toString() {
    if (wrappedFns.has(this)) return nativeCodeTexts.get(this);
    return nativeToString.call(this);
  }, "function toString() { [native code] }", "toString", 0);

  var NativeDate = G.Date;
  var nativePerf = G.performance;
  var perfNowRaw = nativePerf && typeof nativePerf.now === "function"
    ? nativePerf.now.bind(nativePerf)
    : function () { return NativeDate.now(); };

  var nativeSetTimeout = G.setTimeout.bind(G);
  var nativeClearTimeout = G.clearTimeout.bind(G);
  var nativeSetInterval = G.setInterval.bind(G);
  var nativeClearInterval = G.clearInterval.bind(G);
  var nativeRAF = IS_WINDOW && G.requestAnimationFrame ? G.requestAnimationFrame.bind(G) : null;
  var nativeRIC = G.requestIdleCallback ? G.requestIdleCallback.bind(G) : null;
  var nativeCIC = G.cancelIdleCallback ? G.cancelIdleCallback.bind(G) : null;

  var ORIGIN_OFFSET = Math.round(NativeDate.now() - perfNowRaw());
  var rate = 1;
  var perfAnchor = perfNowRaw();
  var perfBase = perfAnchor;
  var animationsEnabled = true;
  var mediaEnabled = true;
  var workerEnabled = true;
  var engineSource = null;
  var workerHookInstalled = false;

  function clampRate(n) {
    var v = Number(n);
    if (!Number.isFinite(v)) return 1;
    return Math.min(16, Math.max(0.1, v));
  }

  function vPerf() {
    return perfBase + (perfNowRaw() - perfAnchor) * rate;
  }

  function vWall() {
    return Math.floor(ORIGIN_OFFSET + vPerf());
  }

  function reanchor() {
    perfBase = vPerf();
    perfAnchor = perfNowRaw();
  }

  var DateNowWrapped = maskNative(function now() {
    return vWall();
  }, "function now() { [native code] }", "now", 0);

  var DateProxy = new Proxy(NativeDate, {
    apply: function (target, thisArg, args) {
      if (args.length === 0) return new NativeDate(vWall()).toString();
      return Reflect.apply(target, thisArg, args);
    },
    construct: function (target, args, newTarget) {
      if (args.length === 0) return Reflect.construct(target, [vWall()], newTarget);
      return Reflect.construct(target, args, newTarget);
    },
    get: function (target, prop, receiver) {
      if (prop === "now") return DateNowWrapped;
      return Reflect.get(target, prop, receiver);
    },
    getOwnPropertyDescriptor: function (target, prop) {
      if (prop === "now") return { value: DateNowWrapped, writable: true, enumerable: false, configurable: true };
      return Reflect.getOwnPropertyDescriptor(target, prop);
    }
  });
  maskNative(DateProxy, "function Date() { [native code] }", "Date", 7);
  try {
    Object.setPrototypeOf(DateProxy, G.Function.prototype);
  } catch (e) {}
  try {
    Object.defineProperty(NativeDate.prototype, "constructor", { value: DateProxy, configurable: true, writable: true });
  } catch (e) {}
  G.Date = DateProxy;

  if (nativePerf) {
    var perfProto = Object.getPrototypeOf(nativePerf);
    if (perfProto) {
      try {
        Object.defineProperty(perfProto, "now", {
          value: maskNative(function now() { return vPerf(); }, "function now() { [native code] }", "now", 0),
          configurable: true, writable: true
        });
      } catch (e) {}
      try {
        Object.defineProperty(perfProto, "timeOrigin", {
          get: maskNative(function timeOriginGetter() { return ORIGIN_OFFSET; }, "get timeOrigin() { [native code] }", "get timeOrigin", 0),
          configurable: true
        });
      } catch (e) {}
    }
  }

  if (IS_WINDOW && typeof Event !== "undefined" && Event.prototype) {
    var tsDesc = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
    if (tsDesc && tsDesc.get) {
      var nativeTimeStamp = tsDesc.get;
      try {
        Object.defineProperty(Event.prototype, "timeStamp", {
          get: maskNative(function timeStampGetter() {
            return perfBase + (nativeTimeStamp.call(this) - perfAnchor) * rate;
          }, "get timeStamp() { [native code] }", "get timeStamp", 0),
          configurable: true
        });
      } catch (e) {}
    }
  }

  var timerMap = new Map();
  var nextTimerId = 1000 + Math.floor(Math.random() * 100000);
  var pumpHandle = null;

  function callTimer(entry) {
    try {
      if (typeof entry.fn === "function") {
        entry.fn.apply(G, entry.args);
      } else if (typeof entry.fn === "string") {
        (0, G.eval)(entry.fn);
      }
    } catch (err) {
      nativeSetTimeout(function () { throw err; }, 0);
    }
  }

  function pump() {
    pumpHandle = null;
    var nowV = vPerf();
    var batch = Array.from(timerMap.entries());
    for (var i = 0; i < batch.length; i++) {
      var id = batch[i][0];
      var entry = batch[i][1];
      if (entry.cancelled || !timerMap.has(id)) continue;
      if (entry.due <= nowV) {
        if (entry.interval == null) {
          timerMap.delete(id);
          callTimer(entry);
        } else {
          entry.due = nowV + entry.interval;
          callTimer(entry);
        }
      }
    }
    var nearest = Infinity;
    timerMap.forEach(function (item) {
      if (!item.cancelled && item.due != null) {
        var remain = item.due - vPerf();
        if (remain < nearest) nearest = remain;
      }
    });
    if (timerMap.size > 0) {
      var realWait = nearest === Infinity ? 16 : Math.max(0, nearest / rate);
      pumpHandle = nativeSetTimeout(pump, Math.min(realWait, 100));
    }
  }

  function wake() {
    if (pumpHandle === null) pumpHandle = nativeSetTimeout(pump, 0);
  }

  G.setTimeout = maskNative(function setTimeout(fn, delay) {
    var args = Array.prototype.slice.call(arguments, 2);
    var d = Number(delay) || 0;
    var id = nextTimerId++;
    timerMap.set(id, { fn: fn, args: args, due: vPerf() + Math.max(0, d), interval: null, cancelled: false });
    wake();
    return id;
  }, "function setTimeout() { [native code] }", "setTimeout", 2);

  G.setInterval = maskNative(function setInterval(fn, delay) {
    var args = Array.prototype.slice.call(arguments, 2);
    var d = Math.max(4, Number(delay) || 0);
    var id = nextTimerId++;
    timerMap.set(id, { fn: fn, args: args, due: vPerf() + d, interval: d, cancelled: false });
    wake();
    return id;
  }, "function setInterval() { [native code] }", "setInterval", 2);

  var clearTimerWrapped = maskNative(function clearTimeout(id) {
    var entry = timerMap.get(Number(id));
    if (entry) {
      entry.cancelled = true;
      timerMap.delete(Number(id));
    }
  }, "function clearTimeout() { [native code] }", "clearTimeout", 1);

  G.clearTimeout = clearTimerWrapped;
  G.clearInterval = maskNative(function clearInterval(id) {
    clearTimerWrapped(id);
  }, "function clearInterval() { [native code] }", "clearInterval", 1);

  if (nativeRAF) {
    var rafMap = new Map();
    var rafPump = null;
    var nextRafId = 1;
    function rafTick() {
      rafPump = null;
      var list = Array.from(rafMap.entries());
      rafMap.clear();
      var ts = vPerf();
      for (var i = 0; i < list.length; i++) {
        try {
          if (typeof list[i][1] === "function") list[i][1](ts);
        } catch (err) {
          nativeSetTimeout(function () { throw err; }, 0);
        }
      }
      if (rafMap.size > 0 && rafPump === null) rafPump = nativeRAF(rafTick);
    }
    G.requestAnimationFrame = maskNative(function requestAnimationFrame(cb) {
      var id = nextRafId++;
      rafMap.set(id, cb);
      if (rafPump === null) rafPump = nativeRAF(rafTick);
      return id;
    }, "function requestAnimationFrame() { [native code] }", "requestAnimationFrame", 1);
    G.cancelAnimationFrame = maskNative(function cancelAnimationFrame(id) {
      rafMap.delete(Number(id));
    }, "function cancelAnimationFrame() { [native code] }", "cancelAnimationFrame", 1);
  }

  if (nativeRIC) {
    G.requestIdleCallback = maskNative(function requestIdleCallback(cb, options) {
      if (!options || options.timeout == null) return nativeRIC(cb, options);
      var scaled = Object.assign({}, options, { timeout: Math.max(0, Number(options.timeout) / rate) });
      return nativeRIC(cb, scaled);
    }, "function requestIdleCallback() { [native code] }", "requestIdleCallback", 1);
    if (nativeCIC) G.cancelIdleCallback = nativeCIC;
  }

  function syncAnimations() {
    if (!IS_WINDOW || !animationsEnabled || typeof document.getAnimations !== "function") return;
    var list;
    try {
      list = document.getAnimations({ subtree: true });
    } catch (e) {
      list = document.getAnimations();
    }
    for (var i = 0; i < list.length; i++) {
      try {
        var anim = list[i];
        if (anim.playState === "idle") continue;
        if (anim.playbackRate !== rate) anim.playbackRate = rate;
      } catch (e) {}
    }
  }

  if (IS_WINDOW) {
    var timeline = document.timeline;
    while (timeline) {
      var desc = Object.getOwnPropertyDescriptor(timeline, "currentTime");
      if (desc && desc.get) {
        try {
          Object.defineProperty(timeline, "currentTime", {
            get: maskNative(function currentTimeGetter() { return vPerf(); }, "get currentTime() { [native code] }", "get currentTime", 0),
            configurable: true
          });
        } catch (e) {}
        break;
      }
      timeline = Object.getPrototypeOf(timeline);
    }

    if (typeof Element !== "undefined" && Element.prototype.animate) {
      var nativeAnimate = Element.prototype.animate;
      Element.prototype.animate = maskNative(function animate() {
        var anim = nativeAnimate.apply(this, arguments);
        if (animationsEnabled) {
          try { anim.playbackRate = rate; } catch (e) {}
        }
        return anim;
      }, "function animate() { [native code] }", "animate", 2);
    }

    nativeSetInterval(syncAnimations, 250);
  }

  function applyMedia(el) {
    try {
      if (!mediaEnabled) {
        if (el.playbackRate !== 1) el.playbackRate = 1;
        return;
      }
      var target = Math.min(16, Math.max(0.0625, rate));
      if (Math.abs(el.playbackRate - target) > 0.001) el.playbackRate = target;
    } catch (e) {}
  }

  function syncMedia() {
    if (!IS_WINDOW) return;
    var list = document.querySelectorAll("video, audio");
    for (var i = 0; i < list.length; i++) applyMedia(list[i]);
  }

  if (IS_WINDOW) {
    if (typeof Document !== "undefined" && Document.prototype.createElement) {
      var nativeCreateElement = Document.prototype.createElement;
      Document.prototype.createElement = maskNative(function createElement() {
        var el = nativeCreateElement.apply(this, arguments);
        if (/^(video|audio)$/i.test(String(arguments[0]))) {
          nativeSetTimeout(function () { applyMedia(el); }, 0);
        }
        return el;
      }, "function createElement() { [native code] }", "createElement", 1);
    }
    nativeSetInterval(syncMedia, 500);
  }

  function installWorkerHook() {
    if (!IS_WINDOW || workerHookInstalled || !engineSource || !G.Worker) return;
    workerHookInstalled = true;
    var NativeWorker = G.Worker;
    var WrappedWorker = maskNative(function Worker(scriptURL, options) {
      if (!(this instanceof WrappedWorker)) return new NativeWorker(scriptURL, options);
      if (!workerEnabled || (options && options.type === "module")) {
        return new NativeWorker(scriptURL, options);
      }
      var abs;
      try {
        abs = new URL(scriptURL, location.href);
      } catch (e) {
        return new NativeWorker(scriptURL, options);
      }
      if ((abs.protocol !== "http:" && abs.protocol !== "https:") || abs.origin !== location.origin) {
        return new NativeWorker(scriptURL, options);
      }
      try {
        var shim = "(function(){var b=" + JSON.stringify(abs.href) +
          ";var o=self.importScripts.bind(self);Object.defineProperty(self,'importScripts',{value:function(){var a=[];for(var i=0;i<arguments.length;i++)a.push(new URL(arguments[i],b).href);return o.apply(null,a);},configurable:true,writable:true});})();\n";
        var boot = "\n;importScripts(" + JSON.stringify(abs.href) + ");\n";
        var blob = new Blob([shim + engineSource + boot], { type: "application/javascript" });
        var blobUrl = URL.createObjectURL(blob);
        var worker = new NativeWorker(blobUrl, options);
        nativeSetTimeout(function () { URL.revokeObjectURL(blobUrl); }, 60000);
        return worker;
      } catch (e) {
        return new NativeWorker(scriptURL, options);
      }
    }, "function Worker() { [native code] }", "Worker", 2);
    WrappedWorker.prototype = NativeWorker.prototype;
    G.Worker = WrappedWorker;
  }

  function setRate(next) {
    var clamped = clampRate(next);
    if (Math.abs(clamped - rate) < 1e-9) return;
    reanchor();
    rate = clamped;
    syncAnimations();
    syncMedia();
  }

  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    workerEnabled = cfg.workerEnabled !== false;
    animationsEnabled = cfg.animationsEnabled !== false;
    mediaEnabled = cfg.mediaEnabled !== false;
    if (cfg.active === true && cfg.mode !== "cdp") setRate(cfg.rate);
    else setRate(1);
    syncAnimations();
    syncMedia();
  }

  if (IS_WINDOW) {
    window.addEventListener("message", function (event) {
      var data = event.data;
      if (!data || typeof data !== "object" || data.channel !== "dom-sync") return;
      if (data.action === "cfg") applyConfig(data.payload);
      if (data.action === "src" && workerEnabled) {
        engineSource = String(data.payload || "");
        installWorkerHook();
      }
    }, false);
    try {
      window.postMessage({ channel: "dom-sync", action: "hi" }, location.origin);
    } catch (e) {
      window.postMessage({ channel: "dom-sync", action: "hi" }, "*");
    }
  }
})();
