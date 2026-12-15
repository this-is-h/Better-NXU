# 开发、测试与发布

## 1. 环境准备

项目指定 pnpm，版本见 `package.json#packageManager`。`pnpm-lock.yaml` 是唯一锁文件。`pnpm-workspace.yaml` 中的 `minimumReleaseAgeExclude` 仅对列出的精确版本免除发布等待时间。

```bash
pnpm install --frozen-lockfile
```

Node 要求 `^22.22.1 || >=24.0.0`。推荐 Node 22，与 CI 一致。

常用命令：

| 命令             | 作用                                                           |
| ---------------- | -------------------------------------------------------------- |
| `pnpm dev`       | 启动 Vite 开发服务器，仅适合构建和公开页面调试                 |
| `pnpm dev:build` | 持续构建完整安装脚本，供 zylib 等代理页面使用 ScriptCat 调试   |
| `pnpm test`      | 运行 `node --test`                                             |
| `pnpm build`     | 生成安装脚本和 metadata                                        |
| `pnpm preview`   | 预览 Vite 输出；不能模拟 ScriptCat                             |
| `pnpm docs`      | 检查 Markdown 本地链接、标题层级、代码围栏、冲突标记和行尾空格 |
| `pnpm check`     | 文档检查、测试、构建、元数据校验和体积输出的发布前统一入口     |

开发服务器无法准确模拟 GM API、`@require` 包装作用域、`@inject-into page`、校园登录态和 WebVPN 跨域 cookie。涉及这些边界的改动必须安装 `dist/better-nxu.user.js` 回归。

### ScriptCat 开发脚本的 GM API 桥接

使用 `pnpm dev` 时，需要在 ScriptCat 中安装开发服务器提供的 `server:Better NXU`，不能只在网页中导入 `/src/main.js`。开发安装脚本会将脚本作用域内的 GM API 交给插件官方客户端，兼容 ScriptCat 中 API 不直接位于 `window` 的情况；不向页面全局挂载 GM API，也不使用本地模拟存储。

若同时出现“GM_info 未提供版本”和 `GM_getValue is not a function`，重启 `pnpm dev`，打开终端提供的开发脚本安装链接（默认 `http://127.0.0.1:5173/__vite-plugin-monkey.install.user.js`，以实际端口为准），更新安装后完整刷新学校页面。仅刷新页面或等待 HMR 不会替换已经安装的开发桥接代码。调试时仅启用开发脚本，停用正式版，避免重复注入。

开发适配仅修改开发安装脚本中交接 GM API 的对象，不生成或扫描插件的私有键，不改变生产客户端、权限与存储域。其注入位置由真实开发服务器回归测试约束；插件升级后位置不匹配会返回明确错误，不静默生成失效脚本。代理页接管本地模块请求时，仍使用下面的完整构建脚本流程。

### zylib 阅读页的开发入口 MIME 错误

如果 `__vite-plugin-monkey.entry.js` 报 `text/html`，且 Network 中地址变为 `https://kns.cnki.net/__vite-plugin-monkey.entry.js`、响应来自 Service Worker，说明本地开发入口被 zylib 代理接管。正常入口应为 `http://127.0.0.1:5173/__vite-plugin-monkey.entry.js`（以开发服务器实际端口为准），返回 `application/javascript`，内容导入 `/@vite/client` 和 `/src/main.js`。

2026-09-25 排查确认：zylib 的 [Service Worker](https://zylib.nxu.edu.cn/sw.js) 代理页面资源，其[代理实现](https://zylib.nxu.edu.cn/assets/bundle.c33e24c5.js)在请求返回 500/404/504/502 时还会尝试将请求 origin 替换成阅读平台 origin。这解释了本地入口变成知网地址的现象。HTTP 200 不代表模块有效，仍需核对最终 URL、响应来源和 Content-Type。不能靠修改 Vite 的 MIME/CORS 或阅读路由解决已经被代理接管的加载。

此类页面使用完整构建脚本调试：

1. 运行 `pnpm dev:build`，等待首次构建完成；一次性验证也可运行 `pnpm build`。
2. 在 ScriptCat 中停用 `server:Better NXU` 开发脚本，安装或更新 `dist/better-nxu.user.js`，仅启用这一份 Better NXU。
3. 完整刷新原来的 zylib 阅读页，确认不再请求 `__vite-plugin-monkey.entry.js`，并检查自动复制提示、选区复制及知网滑块。
4. 修改源码后等待重新构建完成，再将新产物更新到 ScriptCat 并刷新页面。`dev:build` 只监视并构建，不会自动更新 ScriptCat 中的脚本，也不提供 HMR。

保留 zylib 的 Service Worker，它也是正常访问阅读资源的代理组件。构建脚本的主程序为单文件 IIFE，由 ScriptCat 注入，无需页面加载 Vite 模块；原有 `@require`、`@resource` 和 GM 作用域约定保持不变。

本地独立 Chrome 回归使用模拟 Service Worker 和 GM API，复现了开发入口转向知网并返回 HTML 的 MIME 错误；同一受控页面中执行完整构建脚本后，复制提示和真实鼠标事件触发的选区复制均正常，无新增开发模块请求，Service Worker 仍处于控制状态。该验证不代替真实 zylib 登录态与 ScriptCat 回归。

## 2. 本地工作流

工作区接手、分支、commit、更新联动、PR、代码审查与合并规则见 [GitHub 协作开发规范](github-workflow.md)。

1. 阅读改动所属站点 page、它调用的 component/auth/composable，以及对应路由。
2. 确认工作区已有改动，不覆盖他人或未提交文件。
3. 对纯逻辑先写/改 Node 测试，再修改实现。
4. 对 DOM 适配保留超时、空值和手动降级。
5. 运行 `pnpm test`，再运行 `pnpm check`。
6. 在 ScriptCat 中安装构建产物，按受影响页面回归。
7. 记录真实 URL 形态、命中的 site/page、选择器状态和脱敏错误；禁止记录账号、密码、cookie、token、私钥或选中文本。

## 3. 新增页面或路由

### 创建 page

在 `src/sites/<site>/pages/<name>.page.js` 导出：

```js
export async function register() {
  // 页面级编排
}
```

page 应只负责：安装所需运行时、等待页面就绪、挂载组件/调用 auth、处理页面级错误。复杂纯逻辑移入组件或下层模块。

### 注册路由

1. 在 `src/router.js` 顶部静态 import `register`。
2. 把该 `register` 函数直接写入 `JUDGE_TABLE` 条目。
3. 在 `JUDGE_TABLE` 添加条目，具体路径放在通用主机条目前。
4. WebVPN 场景优先判断 `ctx.vpnContext.realHost` 和 `realPath`。
5. 认证或自动提交路由增加 `route-guards.js` 守卫，并在业务入口重复校验。
6. 添加直连、合法代理和伪造代理的测试。
7. 如果新增用户脚本匹配域名，同步 `vite.config.js` 和 `scripts/verify-meta.mjs` 的期望值。

vite-plugin-monkey 官方支持动态 import，但会改用 SystemJS 构建。当前发布合同明确不接受 SystemJS/chunk，因此路由继续使用静态 import；这是一项项目部署决策，不是插件能力限制。

## 4. 新增设置

1. 在 `GM_VALUE_DEFAULTS` 添加稳定键名和默认值。
2. 判断它是否属于“恢复功能默认值”，需要则加入 `SETTINGS_RESET_KEYS`。
3. 通过 `getGMValue` / `setGMValue` 使用，不直接访问 GM API。
4. 在设置页创建响应式模型并加入 `allSettingModels`（功能项先加入 `resettableSettingModels`）；保存监听由这份映射统一生成，数组原地修改也会持久化。不要只添加 `v-model` 或单独维护一份保存键列表。
5. 如果配置结构或语义变化，提升 `ConfigVersion` 并设计旧值迁移。
6. 更新用户设置文档、开发数据表和元数据相关测试（如适用）。
7. 测试首次安装、已有旧值、恢复功能默认值、完全重置四种路径。

账号密码默认 `undefined`；自动登录 UI 必须在凭证不完整时禁用并持久化为 `false`。

`test/settings-panel.test.js` 使用 Vue 编译器运行实际设置组件的 setup，逐一核对模板中的 17 个 `v-model` 与 GM 键的保存、重新加载、数组修改、凭证联动、两种重置和写入失败提示。复选框整行点击的参数来自模板自动解包后的数组，不能再次读取 `.value`。这些测试使用内存 GM 后端，Vant 点击和真实 ScriptCat 存储仍需浏览器回归。

## 5. 引入依赖或远程资源

优先级：现有浏览器 API/项目 helper，其次已有 npm 依赖，最后才新增远程 `@require`/`@resource`。

随主脚本分发的第三方版权和许可统一维护在 [第三方声明](../../THIRD_PARTY_NOTICES.md)。构建只在安装脚本末尾保留一次合并 MIT 声明，元数据文件不重复附带。新增或升级打包依赖时同步清单；不删除必要的版权、授权条件或免责声明。

新增远程可执行或样式资源时：

1. 固定完整版本，禁止 `latest`、`main` 或浮动 semver。
2. 计算并核对 SHA384，使用 ScriptCat/vite-plugin-monkey 期望的 `#sha384-<base64>` 格式。
3. 在 `vite.config.js` 中保持依赖与桥接脚本顺序。
4. 提供资源缺失时的用户可操作降级。
5. 更新 `scripts/verify-meta.mjs` 的数量、名称和固定值。
6. 比较产物原始/gzip 体积并说明增加来源。
7. 真机验证资源被 ScriptCat 接受，UMD 全局落在预期 window。

README/CHANGELOG 是经消毒的非执行内容，允许使用 `main` 无摘要 URL。不要把这一例外扩展到 JS 或 CSS。

### 识别资源缓存

`libraries/verified-assets.js` 使用当前页面来源的 CacheStorage 保存通过 SHA384 校验的公开文件。每次加载都校验摘要，读取超过 1.5 秒时改用匿名下载。写入在后台完成，写入失败不阻塞识别。教务登录按浏览器能力选择一种 Tesseract core，团委使用通用构建。

分别检查首次加载、刷新后复用、单文件损坏、摘要变化、存储受限和离开页面。通知应区分下载与本地计算，同一任务的进度通过 `updateToastHandle()` 更新。完整命中缓存时不应发出识别资源下载请求。

### IDS 滑块资源

WebVPN 的外链、Blob 和 Worker 兼容方案已集中记录在[WebVPN 资源加载排障](webvpn-resource-loading.md)，包括错误对照、嵌套 Blob 与来源还原示例、依赖升级和完整网关脚本验证步骤。

`captcha-recognizer-js@1.0.4/src/core.js`（MIT）的小型算法静态编入脚本。`libraries/slider-recognizer.js` 适配 Worker 的 ORT 和 WASM 加载地址，并在模型会话创建完成后直接通知就绪。升级依赖时需重新核对这三处初始化代码。

`libraries/slider-resources.js` 首次使用时经 `GM.xmlHttpRequest` 匿名下载 ORT 1.31.1 的 `ort.wasm.min.js`、`ort-wasm-simd-threaded.mjs`、`ort-wasm-simd-threaded.wasm` 和识别器 1.0.4 的模型。每个文件优先从 `cdn.jsdelivr.net` 下载，下载或校验失败时单独从 `unpkg.com` 重试一次。两个地址使用同一版本和同一份 SHA384 摘要，摘要取自对应的 npm 发行文件。取消后停止下载。所有地址均通过 GM 后台访问，避免 WebVPN 改写外链。

Worker 只收到本地 Blob URL 与模型 `Uint8Array`，保持单线程 WASM 和原展示坐标映射。单次下载超时为 60 秒，整个初始化上限 90 秒，识别上限 30 秒；同页并发初始化复用同一个 Promise。失败、显式释放及 `pagehide` 会中止请求、拒绝等待中的任务、终止 Worker 并回收 Blob URL，随后允许重试。

安装版的 Blob、URL、Worker 和 WebVPN 地址转换器统一从 `#gm` 导入的 `unsafeWindow` 获取，避免沙箱 `window` 缺少页面函数时漏掉来源还原。测试必须区分这两个对象，并覆盖 Worker 构造失败后的 URL 回收及再次初始化。Vue 的 `@require` 使用与 npm 同版本的 `vue.global.prod.min.js`，构建门禁同时校验生产文件名和 SHA384。

发布前在 ScriptCat 安装构建产物，分别验证 IDS 直连与 WebVPN：首次下载及再次识别、背景图尺寸大于展示尺寸、无缺口、断网/下载失败、初始化超时后的手动回退。检查资源下载未进入 WebVPN 的 `/https/<token>/npm/` 路径，且不再出现 JavaScript 收到登录 HTML 的 MIME 错误。Node 测试与本地真实 WASM 加载不能替代这两条登录流程的实测。

`ids/auth/slider-retry.js` 管理最多三次尝试（首次 + 两次重试）。学校成功时设置 `.sliderContainer_success` 并提交表单，失败约一秒后更新 `#slider-img1/2` 并清空、重画 Canvas。仅当图片来源或画布节点变化（无源图片时检测背景像素变化）才重试；两幅画布均有内容且稳定 120 ms 后才能识别（每 60 ms 检查一次）。新图绘制最多等待 8 秒，推理中换图则丢弃旧结果。拖动后的等待不设失败倒计时，成功标记、关闭验证或 `pagehide` 结束监测；延迟跳转不会触发额外拖动。识别模型在循环外加载，同页并发调用共用一个流程。回归应包含连续三次失败、前两次失败第三次成功、超过一分钟的响应延迟、慢速重绘、节点替换和离开页面的清理。

`utils/slider-drag.js` 提供两种拖动方式。IDS 经 `ids/auth/slider-drag.js` 适配，使用识别出的展示距离派发 `mousedown`、`mousemove`、`mouseup`，目标距离不超过轨道可用宽度。知网启用 `feedback`，按实际位移调整轨迹。两者都有 5 秒超时，页面离开或控件隐藏/移除时停止后续移动；取消时回到按下原点并释放鼠标，有指针序列时同时发送 `pointercancel`。新轨迹需在 ScriptCat 实际页面中回归。

知网依次派发 `pointerdown`（touch 类型）和 `mousedown`，每次移动同时派发指针和鼠标事件，全部以滑块为目标并冒泡到轨道和 document；不支持 PointerEvent 时只使用鼠标。距离和位置仅从当前 DOM 计算，不连接识别服务。相对轨道读取 `getBoundingClientRect()` 位移，兼容小数坐标、缩放、边框及 `left`、`margin`、`transform` 和父节点移动。先按剩余距离分段减速，在目标外约 5 像素处试探后回调。最后 10% 按剩余距离收敛步长，只在贴近端点时使用小步；这一段不再叠加短轨道的延时倍率，每次仍等待下一帧读取实际位移。若连续六次位置不变且已经到达末端，以控件实际限位位置结束，避免回拉使验证失效。中途卡住则中止。完成时先发 `pointerup`，再延迟 60–100 ms 发 `mouseup`；延迟释放也受取消和超时约束。拖动完成只表示事件序列完成，不等同于服务器验证通过。

知网每次拖动后保留 1 秒间隔。相同节点只有观察到离开起点并重新复位、且仍带 `handler_bg` 时才重试；普通 DOM 变化或仍停在末端不会重复提交。节点替换也受同页三次上限约束。真实的指针、鼠标或触摸按下会终止自动操作；切到后台会取消当前拖动，恢复可见后重新扫描。维护时必须验证完成、取消及超时后松开鼠标仍不会带动滑块；IDS 的 document 事件目标保持独立。

知网控件可能在移动事件内完成验证，早于脚本主动释放。站点通过 `isPending` 告知拖动工具当前节点是否仍可见、仍是当前滑块且仍带 `handler_bg`。条件不成立时停止后续移动并在当前位置释放，不回拉到起点；节点移除后额外向 document 派发释放事件，清除无法再经冒泡到达的监听状态。错误回调也核对原控件是否仍待验证，避免已完成、已关闭或已替换的控件弹出过期警告。控件仍待验证时的中途卡住、超时等异常继续保留失败提示；控件消失仅代表本次操作结束，不代替服务器成功判定。

IDS 拖动使用 `requestAnimationFrame` 和 `performance.now()` 按实际经过时间推进，目标时长随距离在 420–700 ms 内变化，不累积固定步数的定时器延迟。保留平滑加速/减速、控件内部起点变化和 1–3 像素纵向偏移，终点始终准确。学校组件以鼠标事件采集 `{a, b, c}` 位移/时间轨迹，移动点采样间隔至少 20 ms、位移至少 2 像素；脚本对普通移动事件做 20 ms 节流，末点仍完整发送。它不会移动系统光标，也不能把合成事件变成真实用户输入；服务器是否接受更短轨迹仍需真机确认。

2026-09-23 本地浏览器、合成画布、相同距离对比：60/120/220 像素拖动分别由 1552/1594/1589 ms 降至 449/528/655 ms，移动事件由每次 48 个降至 20/24/30 个；画布就绪等待由 449 ms 降至 154 ms。这是一次本地测量，受帧率和负载影响，不包含模型冷启动、推理、服务器验证与页面跳转。原实现的主要等待来自固定 48 点与每点 24–32 ms 延迟，再叠加 400 ms 画布等待；不应通过省略鼠标事件或直接改 CSS 来提速。

2026-09-27 知网末段速度对比：同一独立 Chrome、本地带边框和小数尺寸的模拟控件，优化前后各运行三次取中位数。保留前段节奏、末端越界触发、六次限位确认和完整释放事件；末段按剩余距离收敛步长，并缩短释放等待。表中末段从实际位移达到 90% 起计时，包含校正和鼠标释放。

| 轨道行程约值 | 总耗时（原 → 新） | 末段耗时（原 → 新） |
| ------------ | ----------------- | ------------------- |
| 60 px        | 1923 → 646 ms     | 1641 → 373 ms       |
| 120 px       | 1522 → 734 ms     | 1150 → 355 ms       |
| 260 px       | 1714 → 987 ms     | 1155 → 424 ms       |
| 520 px       | 3091 → 1740 ms    | 1931 → 576 ms       |

各组前 90% 耗时变化不超过 6 ms，末段减少约 63%–77%。这是拖动实现的本地对比，不包含知网服务器处理和跳转；更短轨迹在真实 ScriptCat 页面中的通过率仍需复核。

## 6. Vue、Vant 与 DOM

- Vue SFC 内按需 import Vant 组件和函数式 API，不调用全局整包 `vant`。
- 挂载页面使用 `mountVueApp()`；接管页先用 `mountAppPage()`。
- 叠加注入要创建独立容器，不能 mount 到学校页面已有业务根节点。
- IDS 填充按钮不需要 Vant，传 `useVantStyles: false`，避免全量 CSS 污染认证页。
- WebVPN 首页菜单需要成为 `header .rt` 的直接子节点。现有“离屏挂载后搬移根节点”是为了满足原站 CSS 结构，不要改回中间 wrapper。
- DOM 数据使用节点和 `textContent`。`v-html` 只允许源码常量；来自接口、GM 或文档的内容必须消毒。
- 页面监听器需要卸载，或证明同一页面生命周期只注册一次。SPA 回调特别容易重复注册。

## 7. 异步与网络约定

- 所有请求设置合理超时。教师查询、个人课表 ID 和身份验证默认 15 秒，ICS 请求为 20 秒。
- 可重复搜索/加载使用 AbortController 或版本号，旧响应不能覆盖新状态。
- fire-and-forget Promise 必须显式 `void` 且内部捕获，或在调用边界 `.catch()`。
- `setTimeout` 回调内也要捕获可能抛出的资源释放错误。
- worker 创建超时不等于底层 Promise 被取消；现有 OCR 会在迟到 worker 成功后立即 terminate。
- 并发状态要有锁：`authLoginSubmitting`、`jwglExcelExporting`、portal in-flight、工具页加载版本号可作参考。
- 后台标签页句柄、XHR、DOM 监听器、worker、Object URL 都要释放。
- 设置页异步写入通过按键合并的串行队列落盘；重置前必须先等待队列清空。

## 8. 测试现状

当前 Node 测试覆盖：

- IDS 直连与 WebVPN 严格守卫，拒绝其他代理主机的伪造认证路径。
- 所有 WebVPN host/token 构建与解析往返，端口和不安全输入拒绝。
- 最小 ICS 到 Schema 2.0 双节课解析。
- RSA-OAEP + AES-GCM 加解密往返。
- 课表 JSON 解析与文件内容分流（`crypto/parse.js`：明文/加密/超大/无效 JSON 错误码）。
- Excel 导出表生成（`excel-build.js`：课表/详情行布局与空安排拒绝）。
- 固定 `@resource` 在真实 page window 的求值与全局校验。
- 构建元数据、资源摘要、单文件约束和体积输出（由 `verify-meta.mjs`）。
- 设置页全部 16 项绑定的保存/重新读取、数组更新、凭证联动、两种重置和写入失败提示，以及设置写入队列。
- 团委下载 toast 的阶段切换、成功/失败/手动接管和离页清理；文件下载、fetch 超时、snapdom WebVPN 适配和 UserConfig 默认值。

整体行覆盖率门禁为 80%（`pnpm test:coverage`，`scripts/check-coverage.mjs` 解析 Node 内置覆盖率报告并强制阈值）；CI 中低于阈值无法合并。

`verify-docs.mjs` 另行检查根目录、`docs/`、`.github/` 等位置的 Markdown，保证本地链接与标题锚点可解析，并拦截标题跳级、未闭合代码围栏、冲突标记和行尾空格。

适合 Node 测试的内容：URL、文本解析、课表模型、加密、错误码、配置纯函数。依赖学校 DOM 或 GM 的场景应逐步补本地 HTML fixture 和明确测试桩，但测试桩不能编入生产包。

## 9. `verify-meta.mjs` 门禁

脚本会验证：

- 产物版本等于 `package.json`。
- `inject-into=page`、`run-at=document-idle`、`storageName=h.nxu`。
- match/connect 的精确集合和顺序、grant 的精确集合。
- 7 个 require、8 个 resource；可执行/样式远程 URL 均带 SHA384。
- README/CHANGELOG 仅为两个允许浮动的资源。
- user.js 与 meta.js 头部一致。
- `dist` 只有两个 JavaScript 产物，无 SystemJS。
- 输出 user.js 原始与 gzip 体积；当前不设置固定大小上限，显著增长须在 PR 中解释来源和影响。

修改元数据必须同步维护该脚本。项目目前只记录体积、不设固定上限，但 PR 仍应说明显著增长的来源、必要性和真机代价。

## 10. 真机回归矩阵

每次发布至少覆盖与改动相关的行；大范围重构应覆盖全部：

- IDS 直连登录、WebVPN 代理 IDS 登录、自动登录关闭时的填充按钮。
- 凭证缺失/错误、旧图形验证码、滑块验证（含自动识别成功与失败回退）和页面 DOM 缺失。
- 微信 `fast_login=0 -> 1`、二次认证、授权失败回跳。
- 教务域名、IP 和 WebVPN 三种形态；OCR 成功、超时、资源失败、手动降级。
- 教务首页菜单、课表美化、父 iframe 高度、图片/JSON/Excel 导出。
- WebVPN 首页搜索浮球、Better NXU 菜单、三类卡片与配置开关。
- 工具页教师搜索：回车、超过 100 页的匹配结果、首批与单次延时预取上限、滚动加载与大视口滚动手势、批内短间隔与批间延时、加载中重复滚动、最终页提示、预取或加载失败后常驻通知与取消/重试、等待期间连续搜索或离页、无结果、断网、状态 0、超时、登录过期、服务不可用或限流。
- 个人课表自动获取、链接加载、上传明文/加密 JSON、身份验证和导出限制。
- 多人空课表：混合密钥、取消私钥、删除成员、图片/Excel 导出。
- 门户直连/代理从 `#/hall` 切出再切回，确保重新注入且不重复。
- 门户直连/代理点击系统模式卡片及按 Enter：只打开一个目标页，代理转换保留，不出现空窗口 `sessionStorage` 警告；返回的新窗口 `opener` 已断开。工具等直开卡片仍经 GM 打开。
- 知网/万方直连、zylib 与 WebVPN 阅读页：无选区、正常选区复制；知网从 `/reader/read` 首次进入并在同一文档内改写为 `/reader/xml` 后，无需刷新即可使用复制和滑块。覆盖异步插入、边框与小数尺寸、页面缩放、末端校正、同节点失败复位与同页三次上限，以及完成、延迟释放、超时、切后台或手动接管后不按键移动鼠标时滑块不再跟随。
- WebVPN `/h/tools` 直接入口、工具伪失败页与普通失败页自动关闭设置。
- SSL VPN 设置页读写/两种重置，关于页 Markdown 正常/资源失败降级。
- 团委附件：直连识别与下载、CSP、三次失败、资源超时、手动接管、离页中止、关闭开关、下载权限拒绝与完成回调；文章页和代理页无操作。
- 实验室安全平台直连和 WebVPN 入口。登录按钮或链接延迟显示时，进入登录页并点击一次统一身份认证链接。验证手动登录、切换路径、离开页面和等待超时后停止自动操作。
- 评教页面仅显示提示。

2026-09-26 阅读页与门户回归：`pnpm check` 的 162 项测试、文档、ESLint、构建和元数据校验通过。独立 Chrome 的本地模拟页面复现了旧滑块未释放后跟随鼠标、旧门户窗口参数导致 `sessionStorage` 空引用两种故障。完整新构建在直连、zylib、WebVPN 三种 URL 形态下，从 `/reader/read` 经 `replaceState` 改写为 `/reader/xml`，仅加载一个文档即可完成复制与异步滑块拖动；拖动完成和离页取消后均不再跟随真实鼠标。门户直连/代理的点击与 Enter 各打开一个目标页，窗口 `opener` 断开且无警告，直开工具仍走 GM。学校 DOM、代理窗口包装器和 GM 为模拟实现，真实 ScriptCat 与学校服务器验证仍需按上述矩阵回归。

2026-09-27 滑块回归：原工作区的 `pnpm check` 被已有 `test-results` 临时产物的 ESLint 错误阻断；将当前已跟踪文件复制到隔离目录后，原样执行 `pnpm check`，167 项测试、文档、ESLint、构建和元数据校验全部通过。独立 Chrome 在本地模拟控件上复现旧算法因边框与小数尺寸差 2.5 像素即停止的问题；完整新构建通过直连、zylib、WebVPN 路径、指针监听、缩放、margin/transform/父节点位移、同节点第三次成功、离页取消、真实鼠标接管和中途卡住等场景。测试使用本地 DOM 与 GM 模拟，不包含真实 ScriptCat、学校登录态和知网服务器的验证结果。

同日追加成功状态回归：用户确认真实页面能够通过验证，但仍弹失败提示。独立 Chrome 使用上一版完整构建复现了“移动事件内验证成功并隐藏控件，下一帧却抛出控件不可见错误”的误报；修复版在隐藏、移除和退出待验证样式三种状态下，鼠标与指针流程均不再警告或回拉，document 上的按下状态也被释放。中途卡住仍保留失败提示。隔离副本的 `pnpm check` 通过 169 项测试；新增验证使用本地模拟 DOM，修复版的真实 ScriptCat 页面仍需安装后复核。

2026-09-26 浏览器回归：完整构建脚本在独立 Chrome 中逐项操作设置页全部 16 项控件，确认保存后刷新恢复、自定义卡片/菜单整行点击、清空凭证关闭自动登录，以及两种确认重置。设置页使用本地空白页面承载真实 Vue/Vant 界面与模拟 GM 存储，随后新开真实团委附件页读取同一存储，保持网站 CSP；Tesseract 7 识别当前验证码后实际下载了有效附件，下载完成前未调用关页，完成后调用关页且原 `setCode()` 处理器仍保留。固定版本的真实 toast 库显示保存进度和成功提示，结束后没有遗留常驻进度；另一次验证码三次识别失败时保留页面并显示错误 toast。

上述测试使用模拟 GM 桥接和本地缓存的已校验 OCR 资源；真实 ScriptCat 的权限提示、后台资源下载、下载/取消回调和关页授权仍需安装脚本回归。Node 回归另覆盖精确路由、重试上限、失败恢复、手动接管、离页、资源校验与迟到 Worker 清理。

## 11. 调试

启动版本、环境、路由与终止原因使用默认可见的日志级别。生产 debug 默认关闭；在当前页面控制台执行以下语句，并启用控制台的 Verbose/详细级别，再重试相关操作：

```js
globalThis.__BETTER_NXU_DEBUG__ = true;
```

该开关只影响当前文档后续日志，刷新或跳转后会清除。排查启动阶段的 debug 时，在开发者工具中为脚本入口设置断点，刷新后暂停，在脚本执行上下文中设置开关再继续；日常排障使用默认日志即可。关闭调试可设置为 `false`。DOM 等待仅在开始和就绪时记录 debug，不逐次输出轮询。

关注带作用域前缀的日志，如 `[路由]`、`[统一认证]`、`[教务课表]`、`[portal.hall]`。诊断 GM 注入时检查构建产物的 `@grant`、对应 `#gm` 导入和具体 API 是否可用；不要依赖或记录 vite-plugin-monkey 的私有 monkeyWindow 键。

未命中路由时先检查：外层 host/path、`isWebvpn`、`realHost`、`realPath` 和路由顺序。课表分流只记录白名单内的 `courseTableMethod`，不打印完整查询参数。命中但无 UI 时再检查功能开关、等待选择器、远程资源和原站 DOM。入口结束不代表业务成功：页面内部可能跳过操作，或已安装监听器继续处理后续事件。

新增日志统一使用 `MyConsole`：正常跳过用 info，需要人工处理的降级用 warn，异常中止用 error；错误详情传 `{ error }` 以保留错误码和堆栈。不要传整个上下文、GM 配置、DOM、响应正文或课表。脱敏同时覆盖消息、详情和 Error 中的 URL 参数，但不能识别任意自然语言中的个人信息。

## 12. 发布

```bash
pnpm check
```

随后安装 `dist/better-nxu.user.js` 完成人工回归。确认：

- `dist` 只含 `.user.js` 与 `.meta.js`。
- 头部版本、权限、资源和 `@storageName` 正确。
- README/CHANGELOG 已更新；关于页资源在脚本安装/更新后才刷新。关于页 Markdown 来自持续同步的 [Gitee 镜像 `thisish/Better-NXU`](https://gitee.com/thisish/Better-NXU)。
- `CHANGELOG.md` 按 Keep a Changelog 记录用户可见变化。
- 没有修改现有 GM 键语义或遗失配置迁移。

`.github/workflows/build.yml` 在 `main` 的相关路径变化时运行 `pnpm check`，成功后将 `dist` 强制提交回 `main`。仓库分支保护必须允许该 bot 行为，否则应改用 Release/Artifact；不要让 CI 静默失败后仍发布旧产物。完整的 PR 审查、合并和合并后检查见 [GitHub 协作开发规范](github-workflow.md)。
