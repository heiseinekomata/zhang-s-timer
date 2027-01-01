# 料理天王计时器Zhang'sTimer

> 作者：料理天王张 ｜ 修订：v0.01.r2（manifest.version `0.01.2`）

掌勺网页里的时间火候：想快炒就加速，想慢炖就减速，一页一灶，互不串味。基于 Chrome MV3，所有文件均在本目录内，无外部依赖。

![输入图片说明](doc/main01.png)

## 开火前的准备（加载方法）

1. 打开 Chrome，进入 `chrome://extensions`
2. 右上角打开「开发者模式」
3. 点「加载已解压的扩展程序」，选择本文件夹（`Zhang'sTimer v0.01.r2`）
4. 在工具栏固定「料理天王计时器Zhang'sTimer」，点击图标即可为当前标签页调节火候

调整源码后，回到 `chrome://extensions` 点本插件的「重新加载」即可生效。

## 上手用法

- **popup（单灶控时）**：只作用于当前标签页。八档火候（0.1x / 0.25x / 0.5x / 1x / 2x / 4x / 8x / 16x），慢炖到猛火随手切换；可开关本页调速、接管项与重置本页。
- **设置页（灶谱管理）**：点 popup 底部「站点规则与全局设置」，配置全局默认火候、规则范围（全部 / 仅白名单 / 排除黑名单）、单站独立倍率与功能开关。
- **火候优先级**：当前标签页手动档位 > 站点独立倍率 > 全局默认倍率；命中黑名单时该页不生效。
- 未启用快捷键，不显示角标；配置保存在 `chrome.storage.local`，重启浏览器后照旧；仅当前标签页的临时状态存在 `chrome.storage.session`，重启浏览器后清空。

## 后厨结构

| 文件 | 作用 |
| --- | --- |
| `manifest.json` | MV3 清单；`document_start` 在 MAIN 与 ISOLATED world 双注入，覆盖全 iframe |
| `clock-engine.js` | MAIN world 时钟引擎：Date、performance.now/timeOrigin、setTimeout/Interval、requestAnimationFrame、requestIdleCallback、document.timeline.currentTime、Web Animations / CSS 动画、媒体 playbackRate、同源 Worker 尽力注入 |
| `bridge.js` | ISOLATED world 桥梁：转发配置与引擎源码到 MAIN world |
| `background.js` | Service Worker：每标签页状态、站点规则解析、CDP 虚拟时间驱动 |
| `shared.js` | 倍率常量与站点规则匹配，供各页面共用 |
| `popup.html/js`、`options.html/js`、`styles.css` | 界面与设置逻辑 |
| `icon.png` | 料理天王主题图标 |

换档采用「重锚」：切换倍率瞬间保留当前虚拟时刻，火候过渡平滑不跳变；已排队的定时器按虚拟时钟重新计算到期时间。

## 对网站的时钟伪装

让网页侧常见的时钟完整性检查看到与原生一致的行为，减少因察觉时间接口被改写而产生的误判或功能异常：

- **零全局标记**：不在 `window` 上挂 `__TW_ENGINE__` 之类的可枚举对象，重复注入靠 `Function.prototype.toString` 自检幂等；不插入任何页面 DOM 元素，不输出 console 日志。
- **Date 用 Proxy 包装**：`Date.name` / `length` / `Object.getPrototypeOf(Date)` / `Date.prototype.constructor` / `Date.parse` / `Date.UTC` / `instanceof` 全部与原生一致。
- **函数签名伪装**：所有被接管的函数与 getter（`setTimeout`、`setInterval`、`clear*`、`requestAnimationFrame`、`Date.now`、`performance.now/timeOrigin`、`Event.prototype.timeStamp`、`document.timeline.currentTime`、`Element.prototype.animate`、`Document.prototype.createElement`、`Worker`、`Function.prototype.toString`）均保持原生 `name`、`length` 与 `toString() → [native code]`。
- **原型层覆盖**：`performance.now` 与 `timeOrigin` 定义在原型上，`Object.hasOwn(performance, "now")` 仍为 `false`。
- **时间轴自洽**：`Date.now()` 与 `new Date()` 恒为整数毫秒（避免站点把浮点时间戳发给 Java 等强整数服务端时出现 `For input string: "...5999"` 这类解析异常）；`performance.timeOrigin` 亦为整数。未调速时 `performance.now()`、`Date.now()`、`document.timeline.currentTime`、`rAF` 时间戳、`event.timeStamp` 与原生值一致；变速后 `performance.timeOrigin + performance.now() ≈ Date.now()`（误差 <1ms）、`event.timeStamp` 与 `performance.now()` 仍保持同一虚拟时间轴，换档不跳变。
- **跨 world 通信低调化**：使用中性消息通道 `dom-sync`，Worker 源码消息仅在启用 Worker 注入时发送一次。

**不可消除的检测面**：跨 realm 调用其他窗口的 `Function.prototype.toString.call(...)` 可以看到注入函数的真实源码；CDP 实验模式会显示「正在调试」横幅；服务端下发的时间戳、签名与行为风控不受前端伪装影响。本插件不实现针对第三方游戏、考试、抢购等场景的反作弊对抗。

## 火候边界

**可控**：`Date`、`performance.now()` / `timeOrigin`、`setTimeout` / `setInterval`、`requestAnimationFrame`、`requestIdleCallback`、`document.timeline.currentTime`、CSS / Web Animations、`<video>` / `<audio>` 的 `playbackRate`、同源经典 Worker（尽力注入）。

**不可控**：操作系统时钟、浏览器 UI 时钟、其他扩展、扩展自身 Service Worker、`chrome://` 页面、服务端下发的时间戳、跨源 Worker、`type: "module"` 的 Worker、Web Audio 内部调度、屏幕实际刷新率（rAF 回调频率仍为屏幕帧率，但时间戳按倍率推进）。

时钟接口已做原生化伪装（见上节），不做第三方反作弊对抗，不绕过服务端时间校验。

## 内核虚拟火候（CDP 实验模式）

popup 中可对本标签页单独开启。通过 `chrome.debugger` 附着并按 80ms 周期向 `Emulation.setVirtualTimePolicy` 下发虚拟时间预算，实现更底层的时钟推进。

- 开启时自动关闭该页注入式调速，避免双重加速；关闭时自动 `detach`。
- 每次附着会弹授权提示并显示「正在调试」横幅，可随时点击横幅分离。
- 它是「按预算推进虚拟时间」而非平滑实时倍速，遇到页面持续网络等待时可能停顿或卡顿，仅作实验用途。

## 同源 Worker 火候延伸说明

同源经典 Worker 通过 Blob 包装前置注入引擎源码，并修正 `importScripts` 的相对路径基准。若 Worker 依赖 `self.location.href`、相对 `new Worker(...)` 或运行在受限 CSP 下，可能加载失败；此时可在设置中关闭「同源 Worker 火候延伸」以求稳。

---

料理天王计时器Zhang'sTimer · 料理天王张 · v0.01.r2
